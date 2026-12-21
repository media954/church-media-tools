import Cocoa
import Security
import CryptoKit

// Chaser never follows a redirect: the key only ever goes to api.trychaser.com.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

// Reading the saved key back after the Mac was locked, asleep or just updated. The login keychain refuses silent
// reads while locked (errSecInteractionNotAllowed): that is temporary, never a disconnect. Unlock, wake and the app
// coming forward each try again at once; after a failed try a few spaced retries follow. Without an unlock seen
// the retries simply stop and the next trigger starts them again. Still refused after an unlock and every retry:
// the key needs permission (as after an update), which only the person can give (Allow Keychain Access).
// Refused while the Mac is plainly unlocked is permission at once, with no waiting (KeychainOutcome.checked).
// Pure state, so the order of events is tested without Keychain or AppKit (test/ChaserTests.swift).
struct KeychainRecovery {
    enum Event { case unlock, wake, activate }
    static let delays: [Double] = [2, 5, 15, 30, 60]
    private(set) var waiting = false
    private(set) var attempts = 0
    private(set) var sawUnlock = false
    // An event that came while a read was running: tried again as soon as that read ends.
    private(set) var missed = false
    // Bumped whenever waiting ends (a good read, connect or disconnect): an older read's answer is then ignored.
    private(set) var generation = 0
    mutating func begin() {
        guard !waiting else { return }
        waiting = true; attempts = 0; sawUnlock = false
    }
    mutating func end() { waiting = false; attempts = 0; sawUnlock = false; missed = false; generation += 1 }
    // Whether this lifecycle event should try a read now. An unlock restarts the retry budget. The event always
    // counts, even while a read runs (busy): then it waits for that read to end (takeMissed).
    mutating func trigger(_ event: Event, busy: Bool = false) -> Bool {
        guard waiting else { return false }
        if event == .unlock { sawUnlock = true; attempts = 0 }
        if busy { missed = true; return false }
        return true
    }
    // After a read: whether an event came while it ran, so it tries again at once. Clears the flag.
    mutating func takeMissed() -> Bool {
        defer { missed = false }
        return waiting && missed
    }
    // After a refused silent read: seconds until the next try, or nil when the retries are used up.
    mutating func failed() -> Double? {
        guard waiting, attempts < Self.delays.count else { return nil }
        attempts += 1
        return Self.delays[attempts - 1]
    }
    // Retries used up after an unlock: permission is needed, not time.
    var needsPermission: Bool { waiting && sawUnlock && attempts >= Self.delays.count }
}

// One Chaser read or request at a time. Each start gets a ticket and only the newest may finish (clear busy or
// change the connection). Disconnect cancels every ticket, so an answer that lands later can never reconnect.
struct WorkGate {
    private(set) var busy = false
    private var ticket = 0
    mutating func start() -> Int { ticket += 1; busy = true; return ticket }
    func current(_ id: Int) -> Bool { id == ticket }
    mutating func finish(_ id: Int) -> Bool {
        guard id == ticket else { return false }
        busy = false
        return true
    }
    mutating func cancel() { ticket += 1; busy = false }
}

// What a read of the saved key means. Only "locked" is retried silently; the rest need the person.
enum KeychainOutcome: Equatable {
    case saved(key: String, member: String)
    case locked        // temporarily refused: the Mac is locked or the keychain isn't open yet
    case permission    // refused for this app (after an update, or a prompt was declined)
    case missing       // no saved key
    case invalid       // a saved value that isn't a key pair
    case other(OSStatus)
    static func from(_ status: OSStatus, _ data: Data?) -> KeychainOutcome {
        switch status {
        case errSecSuccess:
            guard let data, let pair = try? JSONDecoder().decode([String].self, from: data),
                  pair.count == 2, !pair[0].isEmpty else { return .invalid }
            return .saved(key: pair[0], member: pair[1])
        case errSecInteractionNotAllowed, errSecNotAvailable: return .locked
        case errSecAuthFailed, errSecUserCanceled: return .permission
        case errSecItemNotFound: return .missing
        case errSecDecode: return .invalid
        default: return .other(status)
        }
    }
    // A silent read is refused the same way when the keychain is locked and when this app needs permission (an
    // update changed its signature). Locked before or after the read (or unknown): wait. Unlocked both times:
    // permission now, so the page offers Allow Keychain Access instead of reconnecting forever.
    func checked(locked samples: [Bool?]) -> KeychainOutcome {
        guard self == .locked, !samples.isEmpty, samples.allSatisfy({ $0 == false }) else { return self }
        return .permission
    }
}

// Keep the token in native code. Only the projection below crosses into WebKit, and the key is never logged.
// The main actor owns session state. Startup reads the login keychain off the UI thread.
// The login keychain can require approval again after an ad-hoc update.
// Keep its existing access controls and fail closed when UI would be required.
@MainActor final class Chaser {
    typealias Row = [String:Any]
    nonisolated private static var credential: Row { [
        kSecClass as String:kSecClassGenericPassword,
        kSecAttrService as String:"ca.victoryfaith.media-downloader.chaser",
        kSecAttrAccount as String:"personal"
    ] }

    // The file-based login keychain uses the legacy interaction setting.
    // Keep the override synchronous and restore the caller's prior setting on every exit.
    nonisolated static func silentKeychain(_ operation: () -> OSStatus) -> OSStatus {
        var allowed: DarwinBoolean = false
        let status = SecKeychainGetUserInteractionAllowed(&allowed)
        guard status == errSecSuccess else { return status }
        if !allowed.boolValue { return operation() }
        let disabled = SecKeychainSetUserInteractionAllowed(false)
        guard disabled == errSecSuccess else { return disabled }
        defer { _ = SecKeychainSetUserInteractionAllowed(true) }
        return operation()
    }

    nonisolated static func readCredential() -> (OSStatus, Data?) {
        var query = credential, item: CFTypeRef?
        query[kSecReturnData as String] = true
        let status = silentKeychain { SecItemCopyMatching(query as CFDictionary, &item) }
        return (status, item as? Data)
    }
    // Only on the person's explicit Allow Keychain Access: macOS may show its own permission dialog.
    nonisolated static func readCredentialAllowingPrompt() -> (OSStatus, Data?) {
        var query = credential, item: CFTypeRef?
        query[kSecReturnData as String] = true
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        return (status, item as? Data)
    }
    // Whether the Mac is locked right now: the screen, or the login keychain itself. nil when it can't be told.
    nonisolated static func macLocked() -> Bool? {
        if (CGSessionCopyCurrentDictionary() as? [String:Any])?["CGSSessionScreenIsLocked"] as? Bool == true { return true }
        var keychain: SecKeychain?
        var status = SecKeychainStatus(0)
        guard SecKeychainCopyDefault(&keychain) == errSecSuccess, let keychain,
              SecKeychainGetStatus(keychain, &status) == errSecSuccess else { return nil }
        return status & SecKeychainStatus(kSecUnlockStateStatus) == 0
    }
    // Only cache the projected rows. The saved Keychain credential and member
    // must match before any snapshot can be decrypted, even after a crash.
    private static let snapshot = "VFChaserSnapshotV1"
    nonisolated static func snapshotKey(_ token:String, _ member:String) -> SymmetricKey {
        SymmetricKey(data: SHA256.hash(data: Data(("VFChaser/v1\0" + member + "\0" + token).utf8)))
    }
    nonisolated static func seal(_ rows:[Row], token:String, member:String) -> Data? {
        guard let data = try? JSONSerialization.data(withJSONObject:rows),
              let box = try? AES.GCM.seal(data, using:snapshotKey(token, member)) else { return nil }
        return box.combined
    }
    nonisolated static func unseal(_ data:Data, token:String, member:String) -> [Row]? {
        guard let box = try? AES.GCM.SealedBox(combined:data),
              let clear = try? AES.GCM.open(box, using:snapshotKey(token, member)),
              let value = try? JSONSerialization.jsonObject(with:clear) else { return nil }
        return value as? [Row]
    }
    // First-seen order for Home's "To acknowledge", by task key within one account. The first read of an account
    // marks everything already open as backlog (0); each later read numbers the tasks it hasn't seen one above the
    // highest so far, so a refresh, a relaunch or a new API order never promotes an older task. Chaser's list
    // doesn't give a verified assignment time, so this is the order. Only task keys and numbers: no titles,
    // links or credentials. Sealed like the snapshot, so another key or member can't read or reuse it.
    private static let seenStore = "VFChaserSeenV1"
    nonisolated static func firstSeen(_ rows:[Row], seen prior:[String:Int]?) -> (rows:[Row], seen:[String:Int]) {
        var next = 0
        if let prior { next = (prior.values.max() ?? 0) + 1 }
        var seen:[String:Int] = [:]
        var out:[Row] = []
        for var row in rows {
            if let id = row["key"] as? String {
                let number = seen[id] ?? prior?[id] ?? next
                seen[id] = number
                row["seq"] = number
            }
            out.append(row)
        }
        return (out, seen)
    }
    nonisolated static func seenRows(_ seen:[String:Int]) -> [Row] {
        seen.keys.sorted().map { id -> Row in ["key":id, "seq":seen[id] ?? 0] }
    }
    nonisolated static func seenMap(_ list:[Row]) -> [String:Int] {
        var out:[String:Int] = [:]
        for item in list {
            if let id = item["key"] as? String, let number = item["seq"] as? Int, out[id] == nil { out[id] = number }
        }
        return out
    }
    private var seen:[String:Int]?
    private var seenOwner = ""
    private var refreshTask: Task<Void, Never>?
    private var gate = WorkGate()
    private var busy: Bool { gate.busy }
    private var rows: [Row] = []
    private var key = ""
    private var member = ""
    private var savedMember = ""
    private var valid = false
    private var message = ""
    // Reading the saved key back after a lock (KeychainRecovery). keychain is what the page shows meanwhile:
    // "waiting" (reconnects by itself) or "permission" (Allow Keychain Access); "" otherwise.
    private var recovery = KeychainRecovery()
    private var retryTask: Task<Void, Never>?
    private var keychain = ""
    private weak var page: DropWebView?
    private var watching: [(NotificationCenter, NSObjectProtocol)] = []
    private let session = URLSession(configuration:.ephemeral, delegate:NoRedirect(), delegateQueue:nil)
    nonisolated init() {}

    // Mac Keychain stores a JSON pair. Decode escapes before building the bearer header.
    // Never take a Slack member ID from pasted text.
    nonisolated static func pastedKey(_ input: String) -> String? {
        let edges = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FEFF}\u{200B}"))
        var value = input.trimmingCharacters(in: edges)
        if value.lowercased().hasPrefix("authorization:") {
            value = String(value.dropFirst("authorization:".count)).trimmingCharacters(in: edges)
            guard value.lowercased().hasPrefix("bearer ") else { return nil }
        }
        if value.lowercased().hasPrefix("bearer ") {
            value = String(value.dropFirst(7)).trimmingCharacters(in: edges)
        }
        if value.hasPrefix("[") {
            guard let pair = try? JSONDecoder().decode([String].self, from: Data(value.utf8)),
                  pair.count == 2 else { return nil }
            value = pair[0]
        } else if value.hasPrefix("\"") {
            guard let decoded = try? JSONDecoder().decode(String.self, from: Data(value.utf8)) else { return nil }
            value = decoded
        } else if value.count >= 2, (value.first == "'" && value.last == "'") ||
                  (value.first == "“" && value.last == "”") {
            value = String(value.dropFirst().dropLast())
        }
        value = value.trimmingCharacters(in: edges)
        guard !value.isEmpty, value.lowercased() != "bearer",
              value.unicodeScalars.allSatisfy({ (33...126).contains($0.value) }),
              value.rangeOfCharacter(from: CharacterSet(charactersIn: "\"'[],\\")) == nil else { return nil }
        return value
    }

    enum Failure: Error {
        case rejected(Int, String), identity, format
    }
    nonisolated static func reason(_ error: Error) -> String {
        switch error {
        case Failure.identity: return "Check your Slack member ID. It didn’t match the assignments returned by Chaser."
        case Failure.format: return "Chaser returned an unexpected task format."
        case Failure.rejected(_, "slack_auth_required"): return "Chaser needs Slack authorization. Open Chaser in Slack and check your account."
        case Failure.rejected(_, "invalid_api_key"): return "Chaser didn’t recognize the API key (invalid_api_key). Check that it’s active in Chaser → Connect."
        case Failure.rejected(403, _): return "Chaser denied access. Check your API key permissions."
        case Failure.rejected(429, _), Failure.rejected(_, "rate_limit_exceeded"): return "Chaser is limiting requests. Try again in a minute."
        case Failure.rejected(401, _): return "Chaser couldn’t authenticate this request (HTTP 401). It didn’t specify an invalid key."
        case Failure.rejected(let status, _): return "Chaser rejected the request (HTTP \(status))."
        case let e as URLError where e.code == .timedOut: return "Chaser timed out. Try again."
        case let e as URLError: return "Couldn’t reach api.trychaser.com (network error \(e.errorCode))."
        default: return "Couldn’t read the Chaser response."
        }
    }
    // Why the saved key couldn't be read. Never includes the key.
    nonisolated static func keychainReason(_ status: OSStatus) -> String {
        switch status {
        case errSecItemNotFound: return "The saved Chaser key is gone from Keychain. Choose Connect Chaser to reconnect."
        case errSecInteractionNotAllowed, errSecNotAvailable:
            return "Chaser reconnects on its own once your Mac is unlocked."
        case errSecUserCanceled, errSecAuthFailed:
            return "Media Tools needs permission to read the saved Chaser key, as can happen after an update. Choose Allow Keychain Access, or Connect Chaser."
        default: return "Keychain unavailable (error \(status)). Choose Connect Chaser to reconnect."
        }
    }

    nonisolated static func identity(_ person:Row) -> String? {
        (person["slack_user_id"] as? String) ?? (person["user_id"] as? String) ?? (person["id"] as? String)
    }

    // A channel's display name, or nil. Slack names are lowercase, so an uppercase token such as C0123ABC is a
    // raw conversation ID: never shown (the page falls back to "Slack").
    nonisolated static func channelName(_ channel: Row) -> String? {
        guard var name = (channel["name"] as? String)?.trimmingCharacters(in:.whitespacesAndNewlines) else { return nil }
        if name.hasPrefix("#") { name.removeFirst() }
        guard !name.isEmpty, name.range(of:"^[A-Z][A-Z0-9]{6,}$", options:.regularExpression) == nil else { return nil }
        return name
    }

    // "assigned" marks a row whose assignment to this member was checked here, by Slack member ID among the
    // task's assignees (self-assignments included). Home and My tasks show only rows carrying it.
    nonisolated static func project(_ task: Row, member: String) -> Row? {
        guard !member.isEmpty, let id = task["id"] as? String, !id.isEmpty,
              let title = task["summary"] as? String,
              let people = (task["assignees"] as? [Any])?.compactMap({ $0 as? Row }),
              let me = people.first(where: { Self.identity($0) == member }),
              me["completed_at"] as? String == nil, task["completed_at"] as? String == nil,
              me["completed"] as? Bool != true, task["completed"] as? Bool != true else { return nil }
        var row: Row = ["key":"chaser:"+id,"source":"Chaser","title":title,"assigned":true,
                        "due":task["due_date"] as? String ?? ""]
        // Only when Chaser says so: a missing field is unknown, not "waiting to be acknowledged".
        if let acknowledged = me["has_acknowledged"] as? Bool { row["acknowledged"] = acknowledged }
        if let channel = task["channel"] as? Row, let name = Self.channelName(channel) { row["channel"] = name }
        if let link = task["link"] as? String, let url = URL(string:link),
           url.scheme == "https", let host = url.host, host == "slack.com" || host.hasSuffix(".slack.com") {
            row["link"] = link
        }
        return row
    }

    // Every page of tasks.list?assigned_to_me as this member's open assignments, once each by task ID. A null or
    // malformed sibling (no ID, summary or assignees) is skipped, never fatal to the rest. The member is found
    // from an unambiguous solo assignment when blank, and every usable task must include it.
    nonisolated static func assignments(_ tasks:[Any], member start:String) throws -> (rows:[Row], member:String) {
        var usable:[(task:Row, ids:Set<String>)] = []
        for item in tasks {
            guard let task = item as? Row, let id = task["id"] as? String, !id.isEmpty, task["summary"] is String,
                  let people = task["assignees"] as? [Any] else { continue }
            let ids = Set(people.compactMap { person -> String? in
                guard let row = person as? Row else { return nil }
                return Self.identity(row)
            })
            if !ids.isEmpty { usable.append((task:task, ids:ids)) }
        }
        var member = start
        // Only infer identity from an unambiguous, individually assigned task.
        if member.isEmpty, let solo = usable.first(where: { $0.ids.count == 1 }), let only = solo.ids.first { member = only }
        guard usable.allSatisfy({ $0.ids.contains(member) }) else { throw Failure.identity }
        var rows:[Row] = [], seen = Set<String>()
        for entry in usable {
            if let row = Self.project(entry.task, member:member), let key = row["key"] as? String, seen.insert(key).inserted {
                rows.append(row)
            }
        }
        return (rows, member)
    }

    // Rows from the sealed snapshot. They were projected for this key and member, so they keep their assignment
    // mark; anything without a Chaser key and a title is dropped.
    nonisolated static func restored(_ rows:[Row]) -> [Row] {
        rows.compactMap { item -> Row? in
            guard let key = item["key"] as? String, key.hasPrefix("chaser:"), key.count > 7, item["title"] is String else { return nil }
            var row = item
            row["assigned"] = true
            return row
        }
    }

    // Build only the fields the user's action sets. Chaser keeps omitted fields, including due_time.
    nonisolated static func mutation(_ action:String, id:String, due:String?) -> (method:String, body:Row)? {
        switch action {
        case "complete": return ("complete", ["task_id":id])
        case "acknowledge": return ("acknowledge", ["task_id":id])
        case "reschedule":
            guard let due, due.utf8.count == 10 else { return nil }
            let format = DateFormatter()
            format.locale = Locale(identifier:"en_US_POSIX")
            format.timeZone = TimeZone(secondsFromGMT:0)
            format.dateFormat = "yyyy-MM-dd"
            guard let date = format.date(from:due), format.string(from:date) == due else { return nil }
            return ("update", ["task_id":id, "due_date":due])
        default: return nil
        }
    }

    // tasks.list with its query. URLComponents leaves "+" as is, which servers read as a space: a cursor holding
    // one would fetch the wrong page, so it is encoded too.
    nonisolated static func listURL(_ params:Row) -> URL? {
        guard var parts = URLComponents(string:"https://api.trychaser.com/v2/tasks.list") else { return nil }
        parts.queryItems = params.keys.sorted().map { URLQueryItem(name:$0,value:String(describing:params[$0]!)) }
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of:"+", with:"%2B")
        return parts.url
    }

    // The key is passed in: a reconnect that fails never changes the key in use.
    private func request(_ method:String, _ body:Row, key:String) async throws -> Row {
        var req = URLRequest(url:URL(string:"https://api.trychaser.com/v2/tasks."+method)!,timeoutInterval:15)
        if method == "list" {
            guard let url = Self.listURL(body) else { throw Failure.format }
            req.url = url
        } else {
            req.httpMethod = "POST"
            req.setValue("application/json",forHTTPHeaderField:"Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject:body)
        }
        req.cachePolicy = .reloadIgnoringLocalCacheData
        req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        let (data,response) = try await session.data(for:req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        let json = try? JSONSerialization.jsonObject(with:data) as? Row
        guard (200...299).contains(status), json?["ok"] as? Bool != false else {
            throw Failure.rejected(status,json?["error"] as? String ?? "")
        }
        guard let result = json, result["ok"] as? Bool == true else { throw Failure.format }
        return result
    }

    // Returns the open assignments and the member they were matched to (found from a solo task if blank).
    private func list(key:String, member start:String) async throws -> (rows:[Row], member:String) {
        var cursors = Set<String>()
        var params:Row = ["assigned_to_me":true,"include_completed":false,"limit":50]
        var assigned:[Any] = []
        repeat {
            let page = try await request("list",params,key:key)
            guard let tasks = page["tasks"] as? [Any] else { throw Failure.format }
            assigned.append(contentsOf:tasks)
            let meta = page["response_metadata"] as? Row
            guard let cursor = meta?["next_cursor"] as? String, !cursor.isEmpty else {
                return try Self.assignments(assigned, member:start)
            }
            guard cursors.insert(cursor).inserted, cursors.count < 100 else { throw URLError(.badServerResponse) }
            params["cursor"] = cursor
        } while true
    }

    // This account's first-seen numbers from an earlier launch, or nil (another account, or never read).
    private func loadSeen(key:String, member:String) -> [String:Int]? {
        guard let data = UserDefaults.standard.data(forKey:Self.seenStore),
              let list = Self.unseal(data, token:key, member:member) else { return nil }
        return Self.seenMap(list)
    }

    // A denied update must never delete the previous credential.
    private func save(key:String, member:String) -> Bool {
        guard let data = try? JSONEncoder().encode([key,member]) else { return false }
        return Self.silentKeychain {
            let change = [kSecValueData as String:data]
            let status = SecItemUpdate(Self.credential as CFDictionary, change as CFDictionary)
            guard status == errSecItemNotFound else { return status }
            var add = Self.credential
            add[kSecValueData as String] = data
            return SecItemAdd(add as CFDictionary,nil)
        } == errSecSuccess
    }

    // Every message gets an answer, even one that changes nothing, so the page never waits on a dropped request.
    // ---- The saved key after a lock, sleep or update (KeychainRecovery) ----
    // One read at a time (busy); its answer is dropped if the wait ended meanwhile (connect or disconnect).
    // Never prompts unless the person chose Allow Keychain Access. The key and its value are never logged.
    private func readSaved(web:DropWebView, allowPrompt:Bool = false) {
        func say(_ text:String) {
            message = text
            var result:Row = ["message":text,"connected":false,"valid":false,"rows":[] as [Row],"action":"restore","key":""]
            if !keychain.isEmpty { result["keychain"] = keychain }
            web.call("vfChaserResult",[result])
        }
        retryTask?.cancel(); retryTask = nil
        let generation = recovery.generation
        let ticket = gate.start()
        Task { @MainActor in
            // The lock state is read on both sides of the read: a refusal only counts as "locked" if it was.
            let (status, data, locked) = await Task.detached(priority: .userInitiated) { () -> (OSStatus, Data?, [Bool?]) in
                let before = Self.macLocked()
                let (status, data) = allowPrompt ? Self.readCredentialAllowingPrompt() : Self.readCredential()
                return (status, data, [before, Self.macLocked()])
            }.value
            guard gate.finish(ticket) else { return }   // disconnected meanwhile: this answer is dropped
            guard generation == recovery.generation, key.isEmpty else { return }   // connected or disconnected meanwhile
            switch KeychainOutcome.from(status, data).checked(locked:locked) {
            case .saved(let token, let who):
                stopRecovery()
                key = token; member = who; savedMember = who
                valid = false
                rows = Self.restored(UserDefaults.standard.data(forKey:Self.snapshot).flatMap {
                    Self.unseal($0, token:token, member:who)
                } ?? [])
                handle(["action":"restore"], web:web)   // resume: read Chaser with the key, as at startup
            case .locked where !allowPrompt:
                rows = []; valid = false
                recovery.begin()
                if let delay = recovery.failed() {
                    keychain = "waiting"
                    say(Self.keychainReason(status))
                    retryTask = Task { @MainActor [weak self] in
                        try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
                        guard let self, !Task.isCancelled, self.recovery.waiting, self.key.isEmpty, !self.busy,
                              let web = self.page else { return }
                        self.retryTask = nil
                        self.readSaved(web:web)
                    }
                } else if recovery.needsPermission {
                    keychain = "permission"
                    say(Self.keychainReason(errSecAuthFailed))
                } else {
                    // Still locked and no unlock seen: wait quietly for the next unlock, wake or activation.
                    keychain = "waiting"
                    say(Self.keychainReason(status))
                }
            case .locked, .permission:
                rows = []; valid = false
                recovery.begin()   // an unlock may still bring it back silently
                keychain = "permission"
                say(Self.keychainReason(errSecAuthFailed))
            case .missing, .invalid, .other(_):
                // Nothing to wait for: the page offers Connect Chaser. The Keychain item itself is left alone.
                stopRecovery()
                member = ""; rows = []; valid = false
                say(Self.keychainReason(status == errSecSuccess ? errSecDecode : status))
            }
            // An unlock, wake or activation came while this read ran: try again now rather than drop it.
            if recovery.takeMissed(), key.isEmpty, !busy, let web = page { readSaved(web:web) }
        }
    }
    private func stopRecovery() {
        recovery.end()
        retryTask?.cancel(); retryTask = nil
        keychain = ""
    }
    // Unlock, wake and the app coming forward. One that comes while a read runs (busy) is kept and tried once that
    // read ends; a scheduled retry is replaced by an immediate one.
    private func lifecycle(_ event:KeychainRecovery.Event) {
        guard key.isEmpty, recovery.trigger(event, busy:busy), let web = page else { return }
        readSaved(web:web)
    }
    private func watchLifecycle() {
        guard watching.isEmpty else { return }
        func watch(_ center:NotificationCenter, _ name:Notification.Name, _ event:KeychainRecovery.Event) {
            let token = center.addObserver(forName:name, object:nil, queue:.main) { [weak self] _ in
                let target = self
                Task { @MainActor in target?.lifecycle(event) }
            }
            watching.append((center, token))
        }
        watch(DistributedNotificationCenter.default(), Notification.Name("com.apple.screenIsUnlocked"), .unlock)
        watch(NSWorkspace.shared.notificationCenter, NSWorkspace.sessionDidBecomeActiveNotification, .unlock)
        watch(NSWorkspace.shared.notificationCenter, NSWorkspace.didWakeNotification, .wake)
        watch(NSWorkspace.shared.notificationCenter, NSWorkspace.screensDidWakeNotification, .wake)
        watch(NotificationCenter.default, NSApplication.didBecomeActiveNotification, .activate)
    }

    // Each answer names the request it belongs to (action and key). update, only for an update Chaser was sent:
    // "sending", then "saved" once Chaser accepted it or "unconfirmed". An answer without it changed nothing.
    func handle(_ body:Row, web:DropWebView) {
        func report(_ text:String, update:String? = nil) {
            message = text
            var result:Row = ["message":text,"connected":!key.isEmpty,"valid":valid,"rows":rows,
                              "action":body["action"] as? String ?? "","key":body["key"] as? String ?? ""]
            if let update { result["update"] = update }
            if !keychain.isEmpty && key.isEmpty { result["keychain"] = keychain }
            web.call("vfChaserResult",[result])
        }
        guard let action = body["action"] as? String else { return }
        page = web
        watchLifecycle()
        // Disconnecting always wins: it ends any wait for the saved key and drops whatever is running (a Keychain
        // read, a refresh, a connect), so a late answer can't reconnect. (A connect ends the wait only once the new
        // key is accepted: a cancelled Connect leaves the wait, and its unlock retries, as they were.)
        if action == "disconnect" {
            stopRecovery()
            refreshTask?.cancel(); refreshTask = nil
            gate.cancel()
        }
        // Already working: say so (the answer to that request follows when it finishes).
        // A user's action takes priority over a periodic read.
        // Never interrupt a write, restore or account change.
        if busy && refreshTask != nil && valid && ["complete","acknowledge","reschedule"].contains(action) {
            refreshTask?.cancel()
            refreshTask = nil
            gate.cancel()
            message = "Chaser"
        }
        if busy { report(message.isEmpty ? "Refreshing Chaser…" : message); return }
        if action == "disconnect" {
            let status = Self.silentKeychain { SecItemDelete(Self.credential as CFDictionary) }
            guard status == errSecSuccess || status == errSecItemNotFound else { report("Couldn’t remove the key from Keychain."); return }
            rows = []; key = ""; member = ""; valid = false
            seen = nil; seenOwner = ""
            UserDefaults.standard.removeObject(forKey:Self.snapshot)
            UserDefaults.standard.removeObject(forKey:Self.seenStore)
            UserDefaults.standard.removeObject(forKey:"VFChaser")
            report("")
            return
        }
        var useKey = key, useMember = member
        if action == "connect" {
            let alert = NSAlert()
            alert.messageText = "Connect your Chaser account"
            alert.informativeText = "Paste your personal API key from Chaser → Connect or the saved Media Tools Keychain value. Leave the ID blank to detect it from a solo assignment. After verification, Media Tools saves the key in Mac Keychain if permitted. Otherwise it works for this session only."
            let token = NSSecureTextField(frame:NSRect(x:0,y:34,width:340,height:26))
            token.placeholderString = "Chaser API key"
            let user = NSTextField(frame:NSRect(x:0,y:0,width:340,height:26))
            user.placeholderString = "Slack member ID (optional)"
            let box = NSView(frame:NSRect(x:0,y:0,width:340,height:62))
            box.addSubview(token); box.addSubview(user); alert.accessoryView = box
            alert.window.initialFirstResponder = token
            alert.addButton(withTitle:"Connect"); alert.addButton(withTitle:"Cancel")
            guard alert.runModal() == .alertFirstButtonReturn else { report(message); return }
            guard let value = Self.pastedKey(token.stringValue) else {
                report("Check the pasted key for spaces or extra text. Nothing was sent to Chaser."); return
            }
            let uid = user.stringValue.trimmingCharacters(in:.whitespacesAndNewlines).uppercased()
            guard uid.isEmpty || uid.range(of:"^[UW][A-Z0-9]+$",options:.regularExpression) != nil else {
                report("Check the Slack member ID or leave it blank to auto-detect."); return
            }
            // Tried first; only kept (in memory and Keychain) once Chaser accepts it.
            useKey = value
            useMember = uid
        } else if (action == "restore" || action == "permit") && key.isEmpty {
            // Page reloads reuse an active session, including a session-only connection.
            guard UserDefaults.standard.bool(forKey:"VFChaser") else { stopRecovery(); report(""); return }
            readSaved(web:web, allowPrompt:action == "permit")
            return
        }
        if action == "permit" { report(message); return }   // already connected: nothing to allow
        guard !useKey.isEmpty else { report(message); return }
        // The page's click (or Enter, or a submitted date) is the one deliberate action: no second dialog here.
        var target:(method:String, body:Row)?
        if !["restore","refresh","connect"].contains(action) {
            guard valid, let id = body["key"] as? String, let row = rows.first(where: { $0["key"] as? String == id }),
                  row["title"] is String else { report(message); return }
            guard let change = Self.mutation(action, id:String(id.dropFirst(7)), due:body["due"] as? String) else {
                report(action == "reschedule" ? "Choose a valid Chaser due date." : message)
                return
            }
            target = change
        }
        let wasValid = valid, tryKey = useKey, tryMember = useMember, mutation = target
        let ticket = gate.start()
        if action != "refresh" { valid = false }
        if mutation != nil { UserDefaults.standard.removeObject(forKey:Self.snapshot) }
        report(mutation == nil ? "Refreshing Chaser…" : "Updating Chaser…", update:mutation == nil ? nil : "sending")
        let operation = Task { @MainActor in
            // Replaced (a user's action) or dropped (Disconnect): the newer work owns busy and the connection.
            defer {
                if gate.finish(ticket) { refreshTask = nil }
            }
            var accepted = false
            do {
                if let change = mutation {
                    _ = try await request(change.method,change.body,key:tryKey)
                    accepted = true
                }
                let found = try await list(key:tryKey, member:tryMember)
                guard !Task.isCancelled, gate.current(ticket) else { return }
                let owner = found.member + "\u{0}" + tryKey
                let prior = seenOwner == owner ? seen : loadSeen(key:tryKey, member:found.member)
                let ordered = Self.firstSeen(found.rows, seen:prior)
                seen = ordered.seen; seenOwner = owner
                key = tryKey; member = found.member; rows = ordered.rows
                valid = true
                if action == "connect" {
                    stopRecovery()   // the new key replaces any wait for the old saved one
                    UserDefaults.standard.removeObject(forKey:Self.snapshot)
                    savedMember = member
                    let saved = save(key:key, member:member)
                    UserDefaults.standard.set(saved,forKey:"VFChaser")
                    if !saved { report("Chaser connected for this session only."); return }
                }
                if UserDefaults.standard.bool(forKey:"VFChaser") {
                    UserDefaults.standard.set(Self.seal(rows, token:key, member:savedMember), forKey:Self.snapshot)
                    if let sealed = Self.seal(Self.seenRows(ordered.seen), token:key, member:member) {
                        UserDefaults.standard.set(sealed, forKey:Self.seenStore)
                    }
                }
                report("Chaser · \(rows.count) open · updated "+DateFormatter.localizedString(from:Date(),dateStyle:.none,timeStyle:.short),
                       update:mutation == nil ? nil : "saved")
            } catch {
                guard !Task.isCancelled, gate.current(ticket) else { return }
                valid = false
                // A failed reconnect keeps what was working before (the same key Keychain still holds).
                if action == "connect" { valid = wasValid }
                report(accepted ? "Saved in Chaser. Refresh to see changes." :
                    mutation != nil ? "Update unconfirmed. Refresh before retrying." :
                    Self.reason(error),
                    update:mutation == nil ? nil : accepted ? "saved" : "unconfirmed")
            }
        }
        if action == "refresh" { refreshTask = operation }
    }
}

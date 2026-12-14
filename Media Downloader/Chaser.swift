import Cocoa
import Security

// Keep the token in native code. Only the projection below crosses into WebKit.
final class Chaser: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    typealias Row = [String:Any]
    private let credential: Row = [
        kSecClass as String:kSecClassGenericPassword,
        kSecAttrService as String:"ca.victoryfaith.media-downloader.chaser",
        kSecAttrAccount as String:"personal"
    ]
    private var busy = false
    private var rows: [Row] = []
    private var key = ""
    private var member = ""
    private var valid = false
    private lazy var session = URLSession(configuration:.ephemeral,delegate:self,delegateQueue:nil)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    enum Failure: Error {
        case rejected(Int, String), identity, format
    }
    static func reason(_ error: Error) -> String {
        switch error {
        case Failure.identity: return "Check your Slack member ID. It didn’t match the assignments returned by Chaser."
        case Failure.format: return "Chaser returned an unexpected task format."
        case Failure.rejected(_, "slack_auth_required"): return "Chaser needs Slack authorization. Open Chaser in Slack and check your account."
        case Failure.rejected(_, "invalid_api_key"), Failure.rejected(401, _): return "Chaser rejected the API key. Copy the full key from Connect."
        case Failure.rejected(403, _): return "Chaser denied access. Check your API key permissions."
        case Failure.rejected(429, _), Failure.rejected(_, "rate_limit_exceeded"): return "Chaser is limiting requests. Try again in a minute."
        case Failure.rejected(let status, _): return "Chaser rejected the request (HTTP \(status))."
        case let e as URLError where e.code == .timedOut: return "Chaser timed out. Try again."
        case let e as URLError: return "Couldn’t reach api.trychaser.com (network error \(e.errorCode))."
        default: return "Couldn’t read the Chaser response."
        }
    }

    static func identity(_ person:Row) -> String? {
        (person["slack_user_id"] as? String) ?? (person["user_id"] as? String) ?? (person["id"] as? String)
    }

    static func project(_ task: Row, member: String) -> Row? {
        guard let id = task["id"] as? String, !id.isEmpty,
              let title = task["summary"] as? String,
              let people = task["assignees"] as? [Row],
              let me = people.first(where: { identity($0) == member }),
              me["completed_at"] as? String == nil, task["completed_at"] as? String == nil,
              me["completed"] as? Bool != true, task["completed"] as? Bool != true else { return nil }
        var row: Row = ["key":"chaser:"+id,"source":"Chaser","title":title,
                        "due":task["due_date"] as? String ?? "",
                        "acknowledged":me["has_acknowledged"] as? Bool ?? false]
        if let channel = task["channel"] as? Row, let name = channel["name"] as? String { row["channel"] = name }
        if let link = task["link"] as? String, let url = URL(string:link),
           url.scheme == "https", let host = url.host, host == "slack.com" || host.hasSuffix(".slack.com") {
            row["link"] = link
        }
        return row
    }

    private func request(_ method:String, _ body:Row) async throws -> Row {
        var req = URLRequest(url:URL(string:"https://api.trychaser.com/v2/tasks."+method)!,timeoutInterval:15)
        if method == "list" {
            var parts = URLComponents(url:req.url!,resolvingAgainstBaseURL:false)!
            parts.queryItems = body.map { URLQueryItem(name:$0.key,value:String(describing:$0.value)) }
            req.url = parts.url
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

    private func list() async throws -> [Row] {
        var result:[Row] = [], seen = Set<String>(), cursors = Set<String>()
        var params:Row = ["assigned_to_me":true,"include_completed":false,"limit":50]
        var assigned:[Row] = []
        repeat {
            let page = try await request("list",params)
            guard let tasks = page["tasks"] as? [Row] else { throw Failure.format }
            assigned.append(contentsOf:tasks)
            let meta = page["response_metadata"] as? Row
            guard let cursor = meta?["next_cursor"] as? String, !cursor.isEmpty else {
                let groups = try assigned.map { task -> Set<String> in
                    guard let people = task["assignees"] as? [Row], !people.isEmpty,
                          task["summary"] is String, task["id"] is String else { throw Failure.format }
                    let ids = Set(people.compactMap(Self.identity))
                    guard !ids.isEmpty else { throw Failure.format }
                    return ids
                }
                // Only infer identity from an unambiguous, individually assigned task.
                if member.isEmpty, let solo = groups.first(where: { $0.count == 1 }) { member = solo.first! }
                guard groups.allSatisfy({ $0.contains(member) }) else { throw Failure.identity }
                for task in assigned {
                    if let row = Self.project(task,member:member), let id = row["key"] as? String, seen.insert(id).inserted {
                        result.append(row)
                    }
                }
                return result
            }
            guard cursors.insert(cursor).inserted, cursors.count < 100 else { throw URLError(.badServerResponse) }
            params["cursor"] = cursor
        } while true
    }

    @MainActor func handle(_ body:Row, web:DropWebView) {
        guard !busy, let action = body["action"] as? String else { return }
        func report(_ message:String) {
            web.call("vfChaserResult",[["message":message,"connected":!key.isEmpty,"valid":valid,"rows":rows] as Row])
        }
        if action == "disconnect" {
            let status = SecItemDelete(credential as CFDictionary)
            guard status == errSecSuccess || status == errSecItemNotFound else { report("Couldn’t remove the key from Keychain."); return }
            rows = []; key = ""; member = ""; valid = false
            UserDefaults.standard.removeObject(forKey:"VFChaser")
            report("")
            return
        }
        if action == "connect" {
            let alert = NSAlert()
            alert.messageText = "Connect your Chaser account"
            alert.informativeText = "Use your personal API key from Chaser → Connect and optionally your Slack member ID. Leave the ID blank to detect it from a solo assignment. The key is saved in Mac Keychain after a successful read."
            let token = NSSecureTextField(frame:NSRect(x:0,y:34,width:340,height:26))
            token.placeholderString = "Chaser API key"
            let user = NSTextField(frame:NSRect(x:0,y:0,width:340,height:26))
            user.placeholderString = "Slack member ID (optional)"
            let box = NSView(frame:NSRect(x:0,y:0,width:340,height:62))
            box.addSubview(token); box.addSubview(user); alert.accessoryView = box
            alert.window.initialFirstResponder = token
            alert.addButton(withTitle:"Connect"); alert.addButton(withTitle:"Cancel")
            guard alert.runModal() == .alertFirstButtonReturn else { return }
            let value = token.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
            let uid = user.stringValue.trimmingCharacters(in:.whitespacesAndNewlines).uppercased()
            guard !value.isEmpty, uid.isEmpty || uid.range(of:"^[UW][A-Z0-9]+$",options:.regularExpression) != nil else {
                report("Enter the full key and leave the Slack ID blank to auto-detect."); return
            }
            key = value.lowercased().hasPrefix("bearer ") ? String(value.dropFirst(7)) : value; member = uid; rows = []; valid = false
        } else if action == "restore" {
            guard UserDefaults.standard.bool(forKey:"VFChaser") else { return }
            var query = credential, item:CFTypeRef?
            query[kSecReturnData as String] = true
            guard SecItemCopyMatching(query as CFDictionary,&item) == errSecSuccess,
                  let data = item as? Data, let pair = try? JSONDecoder().decode([String].self,from:data), pair.count == 2 else {
                report("Keychain unavailable. Reconnect Chaser."); return
            }
            key = pair[0]; member = pair[1]
        }
        guard !key.isEmpty else { return }
        var target:String?
        if action == "complete" || action == "acknowledge" {
            guard valid, let id = body["key"] as? String, let row = rows.first(where: { $0["key"] as? String == id }),
                  let title = row["title"] as? String else { return }
            let confirm = NSAlert()
            confirm.messageText = action == "complete" ? "Complete your assignment in Chaser?" : "Acknowledge in Chaser?"
            confirm.informativeText = title
            confirm.addButton(withTitle:action.capitalized); confirm.addButton(withTitle:"Cancel")
            guard confirm.runModal() == .alertFirstButtonReturn else { return }
            target = String(id.dropFirst(7))
        } else if !["restore","refresh","connect"].contains(action) { return }
        busy = true; valid = false
        report(target == nil ? "Refreshing Chaser…" : "Updating Chaser…")
        Task { @MainActor in
            defer { busy = false }
            var accepted = false
            do {
                if let id = target {
                    _ = try await request(action,["task_id":id])
                    accepted = true
                }
                rows = try await list()
                valid = true
                if action == "connect" {
                    let data = try JSONEncoder().encode([key,member])
                    let change = [kSecValueData as String:data]
                    var status = SecItemUpdate(credential as CFDictionary,change as CFDictionary)
                    if status == errSecItemNotFound {
                        var add = credential
                        add[kSecValueData as String] = data
                        status = SecItemAdd(add as CFDictionary,nil)
                    }
                    UserDefaults.standard.set(status == errSecSuccess,forKey:"VFChaser")
                    if status != errSecSuccess { report("Chaser connected for this session only."); return }
                }
                report("Chaser · \(rows.count) open · updated "+DateFormatter.localizedString(from:Date(),dateStyle:.none,timeStyle:.short))
            } catch {
                if action == "connect" { key = ""; member = "" }
                report(accepted ? "Saved in Chaser. Refresh to see changes." :
                    target != nil ? "Update unconfirmed. Refresh before retrying." :
                    Self.reason(error))
            }
        }
    }
}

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

    static func project(_ task: Row, member: String) -> Row? {
        guard let id = task["id"] as? String, !id.isEmpty,
              let title = task["summary"] as? String,
              let people = task["assignees"] as? [Row],
              let me = people.first(where: { $0["id"] as? String == member }),
              me["completed_at"] is NSNull, task["completed_at"] is NSNull else { return nil }
        var row: Row = ["key":"chaser:"+id,"source":"Chaser","title":title,
                        "due":task["due_date"] as? String ?? "",
                        "acknowledged":me["has_acknowledged"] as? Bool ?? false]
        if let link = task["link"] as? String, let url = URL(string:link),
           url.scheme == "https", let host = url.host, host == "slack.com" || host.hasSuffix(".slack.com") {
            row["link"] = link
        }
        return row
    }

    private func request(_ method:String, _ body:Row) async throws -> Row {
        var req = URLRequest(url:URL(string:"https://api.trychaser.com/v2/tasks."+method)!,timeoutInterval:15)
        req.httpMethod = "POST"
        req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization")
        req.setValue("application/json",forHTTPHeaderField:"Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject:body)
        let (data,response) = try await session.data(for:req)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let result = try JSONSerialization.jsonObject(with:data) as? Row,
              result["ok"] as? Bool == true else { throw URLError(.badServerResponse) }
        return result
    }

    private func list() async throws -> [Row] {
        var result:[Row] = [], seen = Set<String>(), cursors = Set<String>()
        var params:Row = ["assigned_to_me":true,"include_completed":false,"limit":50]
        var matched = false
        repeat {
            let page = try await request("list",params)
            guard let tasks = page["tasks"] as? [Row] else { throw URLError(.cannotParseResponse) }
            for task in tasks {
                if (task["assignees"] as? [Row])?.contains(where: { $0["id"] as? String == member }) == true { matched = true }
                if let row = Self.project(task,member:member), let id = row["key"] as? String, seen.insert(id).inserted {
                    result.append(row)
                }
            }
            let meta = page["response_metadata"] as? Row
            guard let cursor = meta?["next_cursor"] as? String, !cursor.isEmpty else {
                if !matched && (!tasks.isEmpty || !cursors.isEmpty) { throw URLError(.userAuthenticationRequired) }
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
            alert.informativeText = "Use your personal API key from Chaser → Connect and your Slack member ID from your profile. The key is saved in Mac Keychain after a successful read."
            let token = NSSecureTextField(frame:NSRect(x:0,y:34,width:340,height:26))
            token.placeholderString = "Chaser API key"
            let user = NSTextField(frame:NSRect(x:0,y:0,width:340,height:26))
            user.placeholderString = "Your Slack member ID"
            let box = NSView(frame:NSRect(x:0,y:0,width:340,height:62))
            box.addSubview(token); box.addSubview(user); alert.accessoryView = box
            alert.window.initialFirstResponder = token
            alert.addButton(withTitle:"Connect"); alert.addButton(withTitle:"Cancel")
            guard alert.runModal() == .alertFirstButtonReturn else { return }
            let value = token.stringValue.trimmingCharacters(in:.whitespacesAndNewlines)
            let uid = user.stringValue.trimmingCharacters(in:.whitespacesAndNewlines).uppercased()
            guard !value.isEmpty, uid.range(of:"^[UW][A-Z0-9]+$",options:.regularExpression) != nil else {
                report("Enter your API key and Slack member ID."); return
            }
            key = value; member = uid; rows = []; valid = false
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
                report("Chaser · updated "+DateFormatter.localizedString(from:Date(),dateStyle:.none,timeStyle:.short))
            } catch {
                if action == "connect" { key = ""; member = "" }
                report(accepted ? "Saved in Chaser. Refresh to see changes." :
                    target != nil ? "Update unconfirmed. Refresh before retrying." :
                    "Chaser unavailable. Check your connection, key and member ID.")
            }
        }
    }
}

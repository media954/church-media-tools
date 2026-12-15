// Compile with Chaser.swift in place of the app entry point.
class DropWebView { func call(_ name:String,_ args:[Any]) {} }
import Foundation
import Security

@main struct ChaserTests {
    static func main() {
        let snapshot = Chaser.seal([["title":"Sound check"]], token:"test", member:"U1")!
        precondition(Chaser.unseal(snapshot, token:"test", member:"U1")?.first?["title"] as? String == "Sound check")
        precondition(Chaser.unseal(snapshot, token:"other", member:"U1") == nil)
        precondition(Chaser.unseal(snapshot, token:"test", member:"U2") == nil)
        precondition(Chaser.unseal(Data(), token:"test", member:"U1") == nil)
        var task: Chaser.Row = ["id":"t1", "summary":"Sound check", "completed_at": NSNull(),
            "due_date":"2026-12-15", "link":"https://example.slack.com/archives/C1/p2",
            "assignees":[["id":"U1","completed_at":NSNull(),"has_acknowledged":true],
                         ["id":"U2","completed_at":"2026-12-14"]]]
        let row = Chaser.project(task,member:"U1")!
        precondition(row["acknowledged"] as? Bool == true)
        precondition(row["key"] as? String == "chaser:t1")
        precondition(row["due"] as? String == "2026-12-15")
        precondition(row["link"] != nil && row["assignees"] == nil)
        precondition(Chaser.project(task,member:"U2") == nil)
        precondition(Chaser.project(task,member:"U3") == nil)
        task["link"] = "https://slack.com.example.org/"
        precondition(Chaser.project(task,member:"U1")?["link"] == nil)
        task["completed_at"] = "2026-12-15"
        precondition(Chaser.project(task,member:"U1") == nil)
        task.removeValue(forKey:"completed_at")
        task["assignees"] = [["slack_user_id":"U3","has_acknowledged":false]]
        task["channel"] = ["name":"vf-media"]
        precondition(Chaser.project(task,member:"U3")?["channel"] as? String == "vf-media")
        precondition(Chaser.reason(Chaser.Failure.rejected(401,"invalid_api_key")).contains("API key"))
        precondition(Chaser.reason(Chaser.Failure.rejected(401,"slack_auth_required")).contains("Slack"))
        precondition(Chaser.reason(Chaser.Failure.identity).contains("member ID"))
        precondition(!Chaser.reason(Chaser.Failure.rejected(400,"private")).contains("private"))
        precondition(Chaser.keychainReason(errSecItemNotFound).contains("Connect Chaser"))
        precondition(Chaser.keychainReason(errSecUserCanceled).contains("update"))
        let move = Chaser.mutation("reschedule", id:"t1", due:"2028-02-29")!
        precondition(move.method == "update")
        precondition(move.body as? [String:String] == ["task_id":"t1", "due_date":"2028-02-29"])
        for invalid in [nil, "", "2026-02-29", "2026-13-01", "2026-2-11", "2026-12-01T00:00Z"] {
            precondition(Chaser.mutation("reschedule", id:"t1", due:invalid) == nil)
        }
        for action in ["complete", "acknowledge"] {
            let change = Chaser.mutation(action, id:"t1", due:"2026-12-14")!
            precondition(change.method == action && change.body as? [String:String] == ["task_id":"t1"])
        }
        precondition(Chaser.mutation("delete", id:"t1", due:nil) == nil)
        print("Chaser projection and mutation checks passed")
    }
}

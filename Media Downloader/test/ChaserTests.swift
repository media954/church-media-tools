// Compile with Chaser.swift in place of the app entry point.
class DropWebView { func call(_ name:String,_ args:[Any]) {} }
import Foundation

@main struct ChaserTests {
    static func main() {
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
        print("Chaser projection checks passed")
    }
}

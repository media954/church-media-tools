// Compile with Chaser.swift in place of the app entry point.
class DropWebView { func call(_ name:String,_ args:[Any]) {} }
import Foundation
import Security

@main struct ChaserTests {
    static func main() {
        // No credentials or actual Keychain items are used.
        var before: DarwinBoolean = false, after: DarwinBoolean = false
        precondition(SecKeychainGetUserInteractionAllowed(&before) == errSecSuccess)
        let denied = Chaser.silentKeychain {
            var inside: DarwinBoolean = true
            precondition(SecKeychainGetUserInteractionAllowed(&inside) == errSecSuccess && !inside.boolValue)
            return Chaser.silentKeychain { errSecInteractionNotAllowed }
        }
        precondition(denied == errSecInteractionNotAllowed)
        precondition(SecKeychainGetUserInteractionAllowed(&after) == errSecSuccess && after.boolValue == before.boolValue)
        // A locked keychain is temporary: the message says it reconnects by itself, never "reopen the app".
        precondition(Chaser.keychainReason(denied).contains("unlocked") && !Chaser.keychainReason(denied).contains("reopen"))
        recoveryChecks()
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
        for paste in ["Ab/C+1==", " Bearer   Ab/C+1==\n", "Authorization: Bearer Ab/C+1==",
                      "\"Ab\\/C+1==\"", "“Ab/C+1==”", "\u{200B}Ab/C+1==\u{FEFF}",
                      "[\"Ab\\/C+1==\",\"U123\"]", "[\"Ab/C+1==\",\"\"]"] {
            precondition(Chaser.pastedKey(paste) == "Ab/C+1==")
        }
        for paste in ["", "Bearer ", "abc def", "abc\r\nX: value", "[\"abc\"]", "\"abc", "abc\",\"U123",
                      "Authorization: Basic abc", "[\"\",\"U123\"]", "abc\u{200B}def"] {
            precondition(Chaser.pastedKey(paste) == nil)
        }
        precondition(Chaser.reason(Chaser.Failure.rejected(401,"private")).contains("HTTP 401"))
        precondition(!Chaser.reason(Chaser.Failure.rejected(401,"private")).contains("private"))
        precondition(Chaser.reason(Chaser.Failure.rejected(200,"invalid_api_key")).contains("invalid_api_key"))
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
        for other in ["connect", "refresh", "restore", "disconnect", "Complete", ""] {
            precondition(Chaser.mutation(other, id:"t1", due:"2026-12-14") == nil)
        }
        // One deliberate action: the change carries only the request, with no confirmation text to show.
        let labels = Mirror(reflecting:Chaser.mutation("acknowledge", id:"t1", due:nil)!).children.map { $0.label ?? "" }
        precondition(labels == ["method", "body"])
        let moveLabels = Mirror(reflecting:move).children.map { $0.label ?? "" }
        precondition(moveLabels == ["method", "body"])
        // A missing acknowledgment is unknown, never "waiting".
        let unknown: Chaser.Row = ["id":"t9", "summary":"Made-up task", "assignees":[["id":"U1"] as Chaser.Row]]
        precondition(Chaser.project(unknown,member:"U1") != nil)
        precondition(Chaser.project(unknown,member:"U1")?["acknowledged"] == nil)
        var waiting = unknown
        waiting["assignees"] = [["id":"U1","has_acknowledged":false] as Chaser.Row]
        precondition(Chaser.project(waiting,member:"U1")?["acknowledged"] as? Bool == false)

        // First-seen order: the first read is backlog (0), later arrivals count up, and a new API order,
        // a duplicate key or a relaunch (the sealed store) never promotes an older task.
        let made = { (ids:[String]) -> [Chaser.Row] in ids.map { ["key":"chaser:"+$0, "title":"Made-up "+$0] } }
        let seq = { (rows:[Chaser.Row]) -> [Int] in rows.map { $0["seq"] as? Int ?? -1 } }
        let first = Chaser.firstSeen(made(["a","b"]), seen:nil)
        precondition(seq(first.rows) == [0, 0])
        let second = Chaser.firstSeen(made(["c","b","a","c"]), seen:first.seen)
        precondition(seq(second.rows) == [1, 0, 0, 1])
        precondition(second.seen == ["chaser:a":0, "chaser:b":0, "chaser:c":1])
        let third = Chaser.firstSeen(made(["a","d","c"]), seen:second.seen)
        precondition(seq(third.rows) == [0, 2, 1] && third.seen["chaser:b"] == nil)
        precondition(seq(Chaser.firstSeen(made(["x"]), seen:[:]).rows) == [1])
        precondition(Chaser.firstSeen([["title":"No key"]], seen:nil).rows.first?["seq"] == nil)
        let stored = Chaser.seal(Chaser.seenRows(third.seen), token:"test", member:"U1")!
        precondition(Chaser.unseal(stored, token:"test", member:"U1").map(Chaser.seenMap) == third.seen)
        precondition(Chaser.unseal(stored, token:"test", member:"U2") == nil)
        precondition(Chaser.seenRows(third.seen).allSatisfy { Set($0.keys) == ["key", "seq"] })
        let empty = Chaser.seal(Chaser.seenRows([:]), token:"test", member:"U1")!
        precondition(Chaser.unseal(empty, token:"test", member:"U1").map(Chaser.seenMap) == [:])

        // Only assignments checked against the member ID carry the mark Home and My tasks require.
        precondition(row["assigned"] as? Bool == true)
        precondition(Chaser.project(task, member:"") == nil)
        // A raw channel ID is never a display name; a real name keeps its words.
        precondition(Chaser.channelName(["name":"C0123ABC"]) == nil)
        precondition(Chaser.channelName(["name":"#vf-media"]) == "vf-media")
        precondition(Chaser.channelName(["id":"C0123ABC"]) == nil && Chaser.channelName(["name":"  "]) == nil)
        var raw = waiting
        raw["channel"] = ["id":"C0123ABC", "name":"C0123ABC"] as Chaser.Row
        precondition(Chaser.project(raw, member:"U1")?["channel"] == nil)

        // One read: assigned, self-assigned, a mirrored repeat, a null sibling, malformed and unassigned records.
        let person = { (id:String) -> Chaser.Row in ["id":id, "completed_at":NSNull()] }
        let made2 = { (id:String, people:[Any]) -> Chaser.Row in ["id":id, "summary":"Made-up "+id, "assignees":people] }
        let page:[Any] = [
            made2("self", [person("U1")]),                       // self-assigned: the only assignee
            NSNull(),                                             // a null sibling
            made2("shared", [person("U2"), person("U1")]),        // assigned with someone else
            made2("self", [person("U1")]),                        // the same task again (mirrored)
            ["summary":"No ID", "assignees":[person("U1")]] as Chaser.Row,
            made2("nobody", []),                                  // unassigned: skipped, not fatal
            made2("odd", [NSNull(), person("U1")]),               // a null assignee beside me
            made2("theirs-done", [person("U1"), ["id":"U2","completed_at":"2030-01-01"] as Chaser.Row]),
        ]
        let read = try! Chaser.assignments(page, member:"")
        precondition(read.member == "U1")
        precondition(read.rows.map { $0["key"] as? String ?? "" } == ["chaser:self", "chaser:shared", "chaser:odd", "chaser:theirs-done"])
        precondition(read.rows.allSatisfy { $0["assigned"] as? Bool == true && $0["source"] as? String == "Chaser" })
        precondition((try? Chaser.assignments(page, member:"U1"))?.rows.count == 4)
        // Reassigned to someone else: a wrong or stale member never borrows another person's work.
        var wrong = false
        do { _ = try Chaser.assignments([made2("moved", [person("U2")])], member:"U1") } catch { wrong = true }
        precondition(wrong)
        precondition((try? Chaser.assignments([], member:"U1"))?.rows.isEmpty == true)
        // Snapshot rows keep their mark; anything else is dropped.
        let back = Chaser.restored([["key":"chaser:a","title":"Made-up"], ["key":"local:b","title":"Local"], ["key":"chaser:","title":"x"], ["title":"No key"]])
        precondition(back.count == 1 && back[0]["assigned"] as? Bool == true)
        print("Chaser projection and mutation checks passed")
    }

    // Reading the saved key back after a lock. Synthetic values only; no Keychain item is touched.
    static func recoveryChecks() {
        let pair = try! JSONEncoder().encode(["test-key", "U1"])
        precondition(KeychainOutcome.from(errSecSuccess, pair) == .saved(key: "test-key", member: "U1"))
        precondition(KeychainOutcome.from(errSecSuccess, Data("nope".utf8)) == .invalid)
        precondition(KeychainOutcome.from(errSecSuccess, try! JSONEncoder().encode(["", "U1"])) == .invalid)
        precondition(KeychainOutcome.from(errSecInteractionNotAllowed, nil) == .locked)
        precondition(KeychainOutcome.from(errSecAuthFailed, nil) == .permission)
        precondition(KeychainOutcome.from(errSecUserCanceled, nil) == .permission)
        precondition(KeychainOutcome.from(errSecItemNotFound, nil) == .missing)
        precondition(KeychainOutcome.from(-1, nil) == .other(-1))
        precondition(Chaser.keychainReason(errSecAuthFailed).contains("Allow Keychain Access"))
        // After an update the silent read is refused just as when locked. Unlocked before and after the read:
        // permission at once. Locked on either side, or the state unknown: still waiting.
        precondition(KeychainOutcome.locked.checked(locked:[false, false]) == .permission)
        precondition(KeychainOutcome.locked.checked(locked:[true, false]) == .locked)
        precondition(KeychainOutcome.locked.checked(locked:[false, true]) == .locked)
        precondition(KeychainOutcome.locked.checked(locked:[nil, false]) == .locked)
        precondition(KeychainOutcome.locked.checked(locked:[]) == .locked)
        precondition(KeychainOutcome.missing.checked(locked:[false, false]) == .missing)
        precondition(KeychainOutcome.from(errSecInteractionNotAllowed, nil).checked(locked:[false, false]) == .permission)

        // A pagination cursor with "+" reaches Chaser as "+", never as a space.
        let next = Chaser.listURL(["assigned_to_me":true, "limit":50, "cursor":"ab+c/d="])!
        precondition(next.absoluteString.contains("cursor=ab%2Bc") && !next.absoluteString.contains("+"))
        precondition(next.absoluteString.contains("assigned_to_me=true") && next.absoluteString.contains("limit=50"))
        precondition(next.host == "api.trychaser.com" && next.path == "/v2/tasks.list")

        // Temporary denial, then success: one retry, then the wait ends and older answers are ignored.
        var r = KeychainRecovery()
        precondition(!r.trigger(.unlock))               // nothing to recover: lifecycle events do nothing
        r.begin()
        let started = r.generation
        precondition(r.failed() == 2 && r.waiting && !r.needsPermission)
        r.end()
        precondition(!r.waiting && r.generation == started + 1)
        precondition(!r.trigger(.wake) && r.failed() == nil)

        // Wake before unlock: retries spaced out, then stop quietly (no unlock seen, so no permission claim).
        r.begin()
        precondition(r.trigger(.wake))
        var delays: [Double] = []
        while let d = r.failed() { delays.append(d) }
        precondition(delays == KeychainRecovery.delays && !r.needsPermission && r.waiting)
        // The unlock arrives: tries again at once with a fresh budget.
        precondition(r.trigger(.unlock) && r.attempts == 0 && r.failed() == 2)

        // Repeated lifecycle events never pile up retries: begin() while waiting keeps the count.
        r.begin()
        precondition(r.attempts == 1)
        precondition(r.trigger(.activate) && r.trigger(.activate) && r.attempts == 1)

        // Persistent denial after an unlock: every retry used, then permission is needed (not more waiting).
        while r.failed() != nil {}
        precondition(r.needsPermission)

        // Disconnect during a retry: the wait ends, the generation moves on, later triggers do nothing.
        let before = r.generation
        r.end()
        precondition(r.generation == before + 1 && !r.trigger(.unlock) && !r.needsPermission)

        // An unlock while a read runs is never lost: it counts at once (unlock seen, fresh budget) and is tried
        // again as soon as that read ends, once.
        var busy = KeychainRecovery()
        busy.begin()
        while busy.failed() != nil {}
        precondition(!busy.trigger(.unlock, busy:true) && busy.missed)
        precondition(busy.sawUnlock && busy.attempts == 0 && !busy.needsPermission)
        precondition(busy.takeMissed() && !busy.takeMissed())
        precondition(!busy.takeMissed())   // nothing came during the next read
        // Disconnect while a read runs: the missed event goes too, and the read's answer belongs to an old wait.
        let during = busy.generation
        precondition(!busy.trigger(.activate, busy:true))
        busy.end()
        precondition(!busy.takeMissed() && busy.generation == during + 1)

        // Disconnect always wins: it cancels the running read or request, whose late finish then changes nothing.
        var gate = WorkGate()
        let read = gate.start()
        precondition(gate.busy && gate.current(read))
        gate.cancel()
        precondition(!gate.busy && !gate.current(read) && !gate.finish(read))
        // New work after it: the old answer still can't clear its busy flag.
        let connect = gate.start()
        precondition(!gate.finish(read) && gate.busy)
        precondition(gate.finish(connect) && !gate.busy)
        // A newer start replaces an older one (a user's action over a periodic refresh).
        let refresh = gate.start(), action = gate.start()
        precondition(!gate.finish(refresh) && gate.busy && gate.finish(action) && !gate.busy)
        print("Keychain recovery checks passed")
    }
}

import EventKit
import Cocoa
import ServiceManagement
import UniformTypeIdentifiers
import WebKit
// Files dropped on the window: the page gets each file's real location (WebKit alone would only give
// it the file's contents, or open the file in place of the app). Other drags (text, links) work as usual.
class DropWebView: WKWebView {
 func droppedPaths(_ info:NSDraggingInfo)->[String]? {
  guard let urls=info.draggingPasteboard.readObjects(forClasses:[NSURL.self],options:[.urlReadingFileURLsOnly:true]) as? [URL],!urls.isEmpty else{return nil}
  return urls.map{$0.path}
 }
 func call(_ function:String,_ arguments:[Any]) {
  guard let data=try? JSONSerialization.data(withJSONObject:arguments),let json=String(data:data,encoding:.utf8) else{return}
  evaluateJavaScript("window."+function+" && window."+function+".apply(null,"+json+")",completionHandler:nil)
 }
 func spot(_ info:NSDraggingInfo)->[Double] {
  let p=convert(info.draggingLocation,from:nil)
  return [Double(p.x),Double(isFlipped ? p.y : bounds.height-p.y)]
 }
 override func draggingEntered(_ sender:NSDraggingInfo)->NSDragOperation {
  guard droppedPaths(sender) != nil else{return super.draggingEntered(sender)}
  call("fileDragOver",spot(sender));return .copy
 }
 override func draggingUpdated(_ sender:NSDraggingInfo)->NSDragOperation {
  guard droppedPaths(sender) != nil else{return super.draggingUpdated(sender)}
  return .copy
 }
 override func draggingExited(_ sender:NSDraggingInfo?) {
  if let sender=sender,droppedPaths(sender) == nil{super.draggingExited(sender);return}
  call("fileDragEnd",[])
 }
 override func prepareForDragOperation(_ sender:NSDraggingInfo)->Bool {
  guard droppedPaths(sender) != nil else{return super.prepareForDragOperation(sender)}
  return true
 }
 override func performDragOperation(_ sender:NSDraggingInfo)->Bool {
  guard let paths=droppedPaths(sender) else{return super.performDragOperation(sender)}
  let p=spot(sender);call("filesDropped",[paths,p[0],p[1]]);return true
 }
 override func concludeDragOperation(_ sender:NSDraggingInfo?) {
  if let sender=sender,droppedPaths(sender) == nil{super.concludeDragOperation(sender)}
 }
}
// The church calendar's tagged VF deadlines. Runs on a background queue, so it only uses the store it is
// given (captured on the main thread), nothing of the app delegate's.
func churchDeadlines(store:EKEventStore, id:String) -> [[String:String]]? {
 guard let cal = store.calendar(withIdentifier:id) else { return nil }
 let now = Date(), gregorian = Calendar(identifier:.gregorian)
 let query = store.predicateForEvents(withStart:gregorian.date(byAdding:.year,value:-2,to:now)!,
  end:gregorian.date(byAdding:.year,value:1,to:now)!,calendars:[cal])
 let date = DateFormatter()
 date.locale = Locale(identifier:"en_US_POSIX")
 date.dateFormat = "yyyy-MM-dd"
 return store.events(matching:query).compactMap { event in
  guard event.isAllDay, let title = event.title, title.hasPrefix("VF • "),
   let notes = event.notes else { return nil }
  let lines = notes.components(separatedBy:.newlines).filter { !$0.isEmpty }
  guard lines.count >= 2, lines[0].hasPrefix("VF-MEDIA-TASK:"),
   let url = URL(string:lines[1]), url.scheme == "https", let host = url.host,
   host == "slack.com" || host.hasSuffix(".slack.com") else { return nil }
  return ["key":lines[0],"title":String(title.dropFirst(5)),"due":date.string(from:event.startDate),
   "source":"Slack","link":url.absoluteString]
 }
}
class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKScriptMessageHandler {
 private let chaser = Chaser()
 private var appPort:Int?
 // ---- Church calendar: read-only EventKit, one shared connection flow ----
 // The page posts {action, request} (plain strings still work). Actions: "refresh" is a silent background read
 // (never prompts, reads only a saved calendar); "ensure" is the first intentional visit to Calendar or My tasks
 // (no prompt after an explicit Disconnect or a dismissed chooser); "connect" and "retry" are the user's own
 // Connect / Try again; "change" always shows the chooser; "settings" opens Privacy › Calendars and rechecks once
 // on return; "disconnect" forgets the calendar until the user connects again. Every interactive request ends in
 // one vfCalendarResult carrying its request number: connected, "" (not connected), cancelled, denied, restricted,
 // needsAccess, noGoogle or unavailable. "asking" and "choose" only say a native sheet is open.
 private var store = EKEventStore()
 private let calendarKey = "VFChurchCalendar"
 private let calendarNameKey = "VFChurchCalendarName"   // [title, account]: finds the same calendar if its ID changes
 private let disconnectedKey = "VFChurchCalendarDisconnected"
 private let dismissedKey = "VFChurchCalendarDismissed"
 private var reading = false            // a background read is running
 private var generation = 0             // bumped when the calendar changes or is forgotten: older reads are dropped
 private var flowOpen = false           // a permission prompt or the chooser is open
 private var flowRequest:Int?           // the newest request waiting on that sheet
 private var settingsRequest:Int?       // a user-initiated trip to System Settings, rechecked once on return
 private var returnWatcher:NSObjectProtocol?
 private var chooser:ChoiceWatcher?
 private final class ChoiceWatcher: NSObject {
  var changed:() -> Void = {}
  @objc func pick(_ sender:Any?) { changed() }
 }
 private enum Access { case full, undecided, denied, restricted, writeOnly }
 private func calendarAccess() -> Access {
  let status = EKEventStore.authorizationStatus(for:.event)
  if #available(macOS 14, *) {
   switch status {
   case .fullAccess: return .full
   case .writeOnly: return .writeOnly
   case .notDetermined: return .undecided
   case .restricted: return .restricted
   default: return .denied
   }
  }
  switch status {
  case .notDetermined: return .undecided
  case .restricted: return .restricted
  case .denied: return .denied
  default: return .full
  }
 }
 private func calendarResult(_ status:String, _ request:Int?, rows:[[String:String]] = [], message:String = "",
                             calendar:[String:String]? = nil, extra:[String:Any] = [:]) {
  var payload:[String:Any] = ["status":status,"rows":rows]
  if let request = request { payload["request"] = request }
  if !message.isEmpty { payload["message"] = message }
  if let calendar = calendar ?? savedName() { payload["calendar"] = calendar }
  for (key, value) in extra { payload[key] = value }
  (web as? DropWebView)?.call("vfCalendarResult", [payload])
 }
 private func savedName() -> [String:String]? {
  guard UserDefaults.standard.string(forKey:calendarKey) != nil,
   let name = UserDefaults.standard.stringArray(forKey:calendarNameKey), name.count == 2 else { return nil }
  return ["title":name[0],"account":name[1]]
 }
 private func churchCalendar(_ body:Any) {
  var action = "refresh", request:Int? = nil
  if let text = body as? String { action = text }
  else if let dict = body as? [String:Any] {
   action = dict["action"] as? String ?? "refresh"
   request = (dict["request"] as? NSNumber)?.intValue
  }
  let prefs = UserDefaults.standard
  switch action {
  case "disconnect":
   generation += 1
   settingsRequest = nil
   prefs.removeObject(forKey:calendarKey)
   prefs.removeObject(forKey:calendarNameKey)
   prefs.set(true, forKey:disconnectedKey)
   calendarResult("", request, extra:["disconnected":true])
  case "settings":
   settingsRequest = request
   watchForReturn()
   if let url = URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars") {
    NSWorkspace.shared.open(url)
   }
  case "ensure", "connect", "retry", "change":
   // One sheet at a time: a second request while one is open is answered when that sheet closes.
   if flowOpen { flowRequest = request; return }
   let manual = action != "ensure"
   if manual { prefs.removeObject(forKey:disconnectedKey); prefs.removeObject(forKey:dismissedKey) }
   ensureCalendar(request, choose:action == "change", manual:manual)
  default:
   backgroundRead(request)
  }
 }
 // Silent: never asks for access or shows a sheet. Reads the saved calendar or says why it can't.
 private func backgroundRead(_ request:Int?) {
  let prefs = UserDefaults.standard
  if flowOpen || (request == nil && reading) { return }
  guard prefs.string(forKey:calendarKey) != nil else {
   var extra:[String:Any] = [:]
   if prefs.bool(forKey:disconnectedKey) { extra["disconnected"] = true }
   if prefs.bool(forKey:dismissedKey) { extra["dismissed"] = true }
   calendarResult("", request, extra:extra)
   return
  }
  switch calendarAccess() {
  case .full: break
  case .undecided:
   calendarResult("needsAccess", request, message:"Calendar access needs to be allowed again. Choose Connect.")
   return
  default: accessProblem(request); return
  }
  guard let cal = savedCalendar() else { unavailable(request); return }
  readCalendar(cal, request)
 }
 private func ensureCalendar(_ request:Int?, choose:Bool, manual:Bool) {
  let prefs = UserDefaults.standard
  if !manual && prefs.bool(forKey:disconnectedKey) { calendarResult("", request, extra:["disconnected":true]); return }
  if !manual && prefs.string(forKey:calendarKey) == nil && prefs.bool(forKey:dismissedKey) {
   calendarResult("", request, extra:["dismissed":true]); return
  }
  switch calendarAccess() {
  case .full: break
  case .undecided:
   // Ask once with the native sheet, then carry on with the same flow.
   flowOpen = true
   flowRequest = request
   calendarResult("asking", request)
   let reply:(Bool, Error?) -> Void = { ok, _ in
    DispatchQueue.main.async {
     self.flowOpen = false
     let latest = self.flowRequest
     if ok {
      self.store = EKEventStore()
      self.generation += 1
      self.ensureCalendar(latest, choose:choose, manual:manual)
     } else { self.accessProblem(latest) }
    }
   }
   if #available(macOS 14, *) { store.requestFullAccessToEvents(completion:reply) }
   else { store.requestAccess(to:.event, completion:reply) }
   return
  default: accessProblem(request); return
  }
  if !choose, let cal = savedCalendar() { readCalendar(cal, request); return }
  let found = calendarChoices()
  if found.google.isEmpty && found.other.isEmpty {
   calendarResult("noGoogle", request, message:"No Google calendar is set up on this Mac. In System Settings → Internet Accounts, choose the church Google account and turn on Calendars. Once it has synced, choose Try again.")
   return
  }
  if !choose, let only = found.unique { rememberCalendar(only); readCalendar(only, request); return }
  showChooser(found.google, found.other, best:found.best, request:request)
 }
 private func accessProblem(_ request:Int?) {
  switch calendarAccess() {
  case .restricted:
   calendarResult("restricted", request, message:"Calendar access is restricted on this Mac (Screen Time or a management profile), so Media Tools can’t read the church calendar. Whoever manages this Mac can allow it.")
  case .writeOnly:
   calendarResult("denied", request, message:"Media Tools can only add events, not read them. In System Settings → Privacy & Security → Calendars, choose Full Access for Media Tools.")
  case .undecided:
   calendarResult("needsAccess", request, message:"Calendar access wasn’t allowed. Choose Connect to be asked again.")
  default:
   calendarResult("denied", request, message:"Calendar access is off for Media Tools. Turn it on in System Settings → Privacy & Security → Calendars.")
  }
 }
 private func unavailable(_ request:Int?) {
  calendarResult("unavailable", request, message:"The chosen calendar isn’t on this Mac right now. Check that Calendars is on for its account in System Settings → Internet Accounts, or choose Try again.")
 }
 // The saved ID first. macOS can give a calendar a new ID when it rebuilds its store: then the one calendar with
 // the same title on the same account is the same calendar. Two or none: unavailable, never a guess.
 private func savedCalendar() -> EKCalendar? {
  let prefs = UserDefaults.standard
  guard let id = prefs.string(forKey:calendarKey) else { return nil }
  if let cal = store.calendar(withIdentifier:id) { return cal }
  guard let name = prefs.stringArray(forKey:calendarNameKey), name.count == 2 else { return nil }
  let same = store.calendars(for:.event).filter { $0.title == name[0] && $0.source.title == name[1] }
  guard same.count == 1 else { return nil }
  prefs.set(same[0].calendarIdentifier, forKey:calendarKey)
  return same[0]
 }
 // Google, as far as EventKit shows it: a CalDAV account named "Google" or after a gmail.com / googlemail.com
 // address. A Google Workspace account on the church's own domain only shows its address, so it can't be told
 // from another CalDAV server: its calendars are offered in the chooser instead of picked automatically.
 private func looksGoogle(_ source:EKSource) -> Bool {
  guard source.sourceType == .calDAV else { return false }
  let title = source.title.lowercased()
  return title.contains("google") || title.hasSuffix("@gmail.com") || title.hasSuffix("@googlemail.com")
 }
 // A Google calendar that could be the shared church one: not the account's own (named after its address),
 // holidays, birthdays or week numbers. Only names are compared, never event contents.
 private func isSecondary(_ cal:EKCalendar) -> Bool {
  let title = cal.title.lowercased()
  return cal.title != cal.source.title && !title.contains("@") && !title.contains("holiday")
   && !title.contains("birthday") && !title.contains("week number")
 }
 private func calendarChoices() -> (google:[EKCalendar], other:[EKCalendar], unique:EKCalendar?, best:EKCalendar?) {
  let usable = store.calendars(for:.event).filter { $0.type != .birthday && $0.type != .subscription }
  let order:(EKCalendar, EKCalendar) -> Bool = { a, b in
   let account = a.source.title.localizedCaseInsensitiveCompare(b.source.title)
   return account == .orderedSame ? a.title.localizedCaseInsensitiveCompare(b.title) == .orderedAscending : account == .orderedAscending
  }
  let google = usable.filter { looksGoogle($0.source) }.sorted(by:order)
  let other = usable.filter {
   !looksGoogle($0.source) && ($0.source.sourceType == .calDAV || $0.source.sourceType == .exchange)
    && $0.source.title.lowercased() != "icloud"
  }.sorted(by:order)
  let secondary = google.filter(isSecondary)
  let unique = secondary.count == 1 ? secondary[0] : nil
  // Only preselected in the chooser, never connected on its own: one secondary Google calendar named for the church.
  let named = secondary.filter { cal in
   let words = cal.title.lowercased().components(separatedBy:CharacterSet.alphanumerics.inverted)
   return words.contains("church") || words.contains("vf") || words.contains("victory")
  }
  return (google, other, unique, unique ?? (named.count == 1 ? named[0] : nil))
 }
 private func rememberCalendar(_ cal:EKCalendar) {
  let prefs = UserDefaults.standard
  if prefs.string(forKey:calendarKey) != cal.calendarIdentifier { generation += 1 }
  prefs.set(cal.calendarIdentifier, forKey:calendarKey)
  prefs.set([cal.title, cal.source.title], forKey:calendarNameKey)
  prefs.removeObject(forKey:disconnectedKey)
  prefs.removeObject(forKey:dismissedKey)
 }
 private func showChooser(_ google:[EKCalendar], _ other:[EKCalendar], best:EKCalendar?, request:Int?) {
  let list = google + other
  flowOpen = true
  flowRequest = request
  calendarResult("choose", request, extra:["candidates":list.map { ["title":$0.title,"account":$0.source.title] }])
  let alert = NSAlert()
  alert.messageText = "Choose your church calendar"
  alert.informativeText = google.isEmpty
   ? "No Google account was recognised by name. A Google account on the church’s own domain shows its address: choose its calendar. If it’s missing, turn on Calendars for it in System Settings → Internet Accounts."
   : "Choose the Google calendar that holds the VF deadlines. Media Tools only reads tagged VF deadlines from it."
  let menu = NSPopUpButton(frame:NSRect(x:0,y:0,width:360,height:28), pullsDown:false)
  // Items go straight into the menu: addItem(withTitle:) would drop a second calendar with the same name.
  menu.menu?.addItem(NSMenuItem(title:"Choose a calendar…", action:nil, keyEquivalent:""))
  for (i, cal) in list.enumerated() {
   if i == google.count && i > 0 { menu.menu?.addItem(.separator()) }
   let item = NSMenuItem(title:"\(cal.title) — \(cal.source.title)", action:nil, keyEquivalent:"")
   item.representedObject = cal.calendarIdentifier
   menu.menu?.addItem(item)
  }
  alert.accessoryView = menu
  alert.addButton(withTitle:"Connect")
  alert.addButton(withTitle:"Cancel")
  let connect = alert.buttons[0]
  let preselect = UserDefaults.standard.string(forKey:calendarKey).flatMap { id in list.contains { $0.calendarIdentifier == id } ? id : nil }
   ?? best?.calendarIdentifier
  if let id = preselect, let item = menu.itemArray.first(where:{ $0.representedObject as? String == id }) { menu.select(item) }
  else { menu.selectItem(at:0) }
  // Connect only once a real calendar is selected.
  let watcher = ChoiceWatcher()
  watcher.changed = { connect.isEnabled = menu.selectedItem?.representedObject is String }
  menu.target = watcher
  menu.action = #selector(ChoiceWatcher.pick(_:))
  chooser = watcher
  watcher.changed()
  alert.beginSheetModal(for:window) { response in
   self.flowOpen = false
   self.chooser = nil
   let latest = self.flowRequest
   if response == .alertFirstButtonReturn, let id = menu.selectedItem?.representedObject as? String,
      let cal = self.store.calendar(withIdentifier:id) {
    self.rememberCalendar(cal)
    self.readCalendar(cal, latest)
    return
   }
   // Cancel keeps a working connection as it was; otherwise no more automatic asking until the user connects.
   if let cal = self.savedCalendar() { self.readCalendar(cal, latest, extra:["cancelled":true]); return }
   UserDefaults.standard.set(true, forKey:self.dismissedKey)
   self.calendarResult("cancelled", latest)
  }
 }
 private func readCalendar(_ cal:EKCalendar, _ request:Int?, extra:[String:Any] = [:]) {
  let id = cal.calendarIdentifier, gen = generation, store = self.store
  let info = ["title":cal.title,"account":cal.source.title]
  if request == nil { reading = true }
  DispatchQueue.global(qos:.utility).async {
   let rows = churchDeadlines(store:store, id:id)
   DispatchQueue.main.async {
    if request == nil { self.reading = false }
    // Disconnected or changed meanwhile: that newer request answers instead.
    guard gen == self.generation, UserDefaults.standard.string(forKey:self.calendarKey) == id else { return }
    if let rows = rows { self.calendarResult("connected", request, rows:rows, calendar:info, extra:extra) }
    else { self.unavailable(request) }
   }
  }
 }
 // After the user opens Privacy › Calendars from the page: on coming back, check once and carry on connecting.
 private func watchForReturn() {
  guard returnWatcher == nil else { return }
  returnWatcher = NotificationCenter.default.addObserver(forName:NSApplication.didBecomeActiveNotification, object:nil, queue:.main) { [weak self] _ in
   guard let self = self, let request = self.settingsRequest else { return }
   self.settingsRequest = nil
   // A store made before access changed can miss the calendars.
   self.store = EKEventStore()
   self.generation += 1
   self.churchCalendar(["action":"connect","request":request] as [String:Any])
  }
 }
 var window:NSWindow!; var web:WKWebView!; var process:Process?; var pipe:Pipe?; var initialPageLoaded=false
 // Settings › Open at Login (assets/login.js). The page always gets what macOS reports, never a saved preference,
 // and nothing is registered until the user turns the switch on. The work is a per-user LaunchAgent (LoginAgent,
 // below), done on its own queue; every answer carries the action it answers so the page can drop stale ones.
 private func loginResult(_ status:String, _ error:String, action:String) {
  var body:[String:String] = ["status":status, "action":action]
  if !error.isEmpty { body["error"] = error }
  (web as? DropWebView)?.call("vfLoginItem", [body])
 }
 private func loginItem(_ action:String) {
  if action == "openSettings" {
   if #available(macOS 13.0, *) { SMAppService.openSystemSettingsLoginItems() }
   return
  }
  guard action == "status" || action == "enable" || action == "disable" else { return }
  let path = Bundle.main.bundlePath, bundleID = Bundle.main.bundleIdentifier
  LoginAgent.queue.async {
   let answer = LoginAgent.perform(action, path:path, bundleID:bundleID)
   DispatchQueue.main.async { self.loginResult(answer.status, answer.error, action:action) }
  }
 }
 private func watchLoginItem() {
  // Login Items can be changed in System Settings while the app is open: recheck whenever it comes back.
  NotificationCenter.default.addObserver(forName:NSApplication.didBecomeActiveNotification,object:nil,queue:.main){ [weak self] _ in
   guard let self = self, self.initialPageLoaded else { return }
   self.loginItem("status")
  }
 }
 func applicationDidFinishLaunching(_ notification:Notification) {
  let menu=NSMenu(); let appItem=NSMenuItem(); menu.addItem(appItem); let appMenu=NSMenu(); appItem.submenu=appMenu
  appMenu.addItem(withTitle:"Quit Media Tools",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
  let editItem=NSMenuItem();menu.addItem(editItem);let edit=NSMenu(title:"Edit");editItem.submenu=edit
  for (title,action,key) in [("Copy","copy:","c"),("Paste","paste:","v"),("Cut","cut:","x"),("Select All","selectAll:","a")] {edit.addItem(withTitle:title,action:Selector(action),keyEquivalent:key)}
  let viewItem = NSMenuItem()
  let viewMenu = NSMenu(title: "View")
  viewItem.submenu = viewMenu
  menu.addItem(viewItem)
  let fullScreen = viewMenu.addItem(withTitle:"Toggle Full Screen",action:#selector(NSWindow.toggleFullScreen(_:)),keyEquivalent:"f")
  fullScreen.keyEquivalentModifierMask = [.command,.control]
  NSApp.mainMenu=menu
  let config=WKWebViewConfiguration();config.mediaTypesRequiringUserActionForPlayback=[];config.userContentController.add(self,name:"chooseFolder");config.userContentController.add(self,name:"chooseFile");config.userContentController.add(self,name:"openFolder");config.userContentController.add(self,name:"quitForUpdate");config.userContentController.add(self,name:"churchCalendar")
  config.userContentController.add(self,name:"loginItem")
  config.userContentController.add(self,name:"chaser")
  web=DropWebView(frame:.zero,configuration:config); web.navigationDelegate=self; web.underPageBackgroundColor=NSColor(white:0.13,alpha:1)
  window=NSWindow(contentRect:NSRect(x:0,y:0,width:1200,height:820),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
  window.appearance=NSAppearance(named:.darkAqua);window.title="Media Tools";window.minSize=NSSize(width:760,height:620);window.collectionBehavior.insert(.fullScreenPrimary);window.contentView=web;window.center();window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
  // Closing the window quits (below), so it is asked about first, while the page is still there to answer.
  window.isReleasedWhenClosed=false;window.delegate=self
  // Log out, restart and shut down are never held up by a question.
  NSWorkspace.shared.notificationCenter.addObserver(forName:NSWorkspace.willPowerOffNotification,object:nil,queue:.main){ [weak self] _ in
   self?.poweringOff=true
   // A log out that was cancelled: questions come back.
   DispatchQueue.main.asyncAfter(deadline:.now()+60) { self?.poweringOff=false }
  }
  watchLoginItem()
  // An agent left pointing at another copy of the app now opens this one (see LoginAgent).
  let bundlePath = Bundle.main.bundlePath, bundleID = Bundle.main.bundleIdentifier
  LoginAgent.queue.async { LoginAgent.repair(path:bundlePath, bundleID:bundleID) }
  guard let root=Bundle.main.resourceURL else{return}
  let p=Process();process=p;p.executableURL=root.appendingPathComponent("python/bin/python3");p.arguments=[root.appendingPathComponent("tool/server.py").path,"--no-browser"]
  var env=ProcessInfo.processInfo.environment;env["PYTHONHOME"]=root.appendingPathComponent("python").path;env["PYTHONDONTWRITEBYTECODE"]="1";env["VF_PARENT_PID"]=String(getpid());p.environment=env
  let out=Pipe();pipe=out;p.standardOutput=out
  let logDirectory = env["VF_STORAGE"].map { URL(fileURLWithPath:$0,isDirectory:true) }
    ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs",isDirectory:true)
  try? FileManager.default.createDirectory(at:logDirectory,withIntermediateDirectories:true)
  let log=logDirectory.appendingPathComponent("VF Media Downloader Redesign.log")
  FileManager.default.createFile(atPath:log.path,contents:nil);p.standardError=try? FileHandle(forWritingTo:log)
  // The helper ending on its own while the app is open (a crash) would leave every request failing silently.
  p.terminationHandler={ [weak self] _ in
   DispatchQueue.main.async { [weak self] in self?.helperStopped() }
  }
  do {
   try p.run()
  } catch {
   showStartupError(error.localizedDescription)
   return
  }
  // Read the helper's readiness line off the main thread. WebKit can then load on
  // the next main run loop without reconfiguring a live FileHandle event source.
  DispatchQueue.global(qos:.userInitiated).async { [weak self] in
   let stream = out.fileHandleForReading
   let data = stream.availableData
   let line = String(decoding:data,as:UTF8.self).split(separator:"\n").first
   let url = line.flatMap { URL(string:String($0)) }
   DispatchQueue.main.async { [weak self] in
    guard let self = self else { return }
    guard let url = url, url.scheme == "http", url.host == "127.0.0.1" else {
     self.showStartupError("The local download service didn’t start. Quit the app and try again.")
     return
    }
    self.openInitialPage(url)
   }
  }
 }
 func showStartupError(_ message: String, title: String = "Could not start Media Tools") {
  let alert = NSAlert()
  alert.messageText = title
  alert.informativeText = message
  alert.runModal()
 }
 // Only once the helper had started (appPort known: a failed start already says so) and not while quitting.
 private var helperStopping=false
 private func helperStopped() {
  guard !helperStopping, appPort != nil else { return }
  helperStopping=true   // said once
  showStartupError("The local download service stopped, so downloads and the rest of the app won’t work. Quit Media Tools and open it again.",
   title:"Media Tools stopped working")
 }
 // The page's web process crashed or was stopped: load it again rather than leave a blank window. Crashing again
 // within a minute: say so instead, so a page that keeps crashing doesn't reload forever.
 private var lastPageCrash:Date?
 func webViewWebContentProcessDidTerminate(_ webView:WKWebView) {
  let now=Date()
  defer { lastPageCrash=now }
  if let last=lastPageCrash, now.timeIntervalSince(last) < 60 {
   showStartupError("The window stopped responding twice in a minute. Quit Media Tools and open it again.",
    title:"Media Tools stopped working")
   return
  }
  if webView.url != nil { webView.reload() }
 }
 func openInitialPage(_ url: URL) {
  appPort = url.port
  web.load(URLRequest(url:url))
  DispatchQueue.main.asyncAfter(deadline:.now()+5) { [weak self] in
   guard let self = self, !self.initialPageLoaded else { return }
   self.web.load(URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData))
  }
 }
 func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
  initialPageLoaded = true
 }
 func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
  if navigationAction.targetFrame == nil,let url=navigationAction.request.url{openOutside(url);decisionHandler(.cancel);return}
  if navigationAction.targetFrame?.isMainFrame == true,let url=navigationAction.request.url,!isAppPage(url){
   // Another page on this Mac (a different port) never replaces the app; links elsewhere open in the browser.
   if url.host != "127.0.0.1" { openOutside(url) }
   decisionHandler(.cancel);return
  }
  decisionHandler(.allow)
 }
 // Only web, mail and Slack links leave the app. Anything else a page could name (file:, smb:, another app's
 // scheme) is ignored.
 private func openOutside(_ url:URL) {
  guard let scheme=url.scheme?.lowercased(), ["http","https","mailto","slack"].contains(scheme) else { return }
  NSWorkspace.shared.open(url)
 }
 // appPort is set from the helper's address before the first load, so nothing loads before it is known.
 private func isAppPage(_ url:URL) -> Bool {
  guard let port = appPort else { return false }
  return url.scheme == "http" && url.host == "127.0.0.1" && url.port == port
 }
 func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage) {
  // Every handler: only the app's own page (main frame, http://127.0.0.1 on the helper's port).
  let origin = message.frameInfo.securityOrigin
  guard message.frameInfo.isMainFrame, let port = appPort, origin.`protocol` == "http", origin.host == "127.0.0.1",
        origin.port == port else { return }
  switch message.name {
  case "chaser":
   if let body = message.body as? [String:Any], let view = web as? DropWebView { chaser.handle(body,web:view) }
  case "chooseFolder":
   let panel=NSOpenPanel();panel.canChooseDirectories=true;panel.canChooseFiles=false;panel.allowsMultipleSelection=false;panel.canCreateDirectories=true;panel.prompt="Choose folder"
   present(panel,callback:"folderChosen")
  case "chooseFile":
   let panel=NSOpenPanel();panel.canChooseDirectories=false;panel.canChooseFiles=true;panel.allowsMultipleSelection=false;panel.allowedContentTypes=[UTType.audio,UTType.movie]+["mkv","webm","opus"].compactMap{UTType(filenameExtension:$0)};panel.prompt="Choose recording"
   present(panel,callback:"fileChosen")
  case "openFolder":
   // Home's folder button: pick any folder, starting in the download folder, and open it in Finder.
   let panel=NSOpenPanel();panel.canChooseDirectories=true;panel.canChooseFiles=false;panel.allowsMultipleSelection=false;panel.prompt="Open";panel.message="Which folder do you want to open?"
   if let body=message.body as? [String:Any],let start=body["start"] as? String,!start.isEmpty{panel.directoryURL=URL(fileURLWithPath:start,isDirectory:true)}
   panel.beginSheetModal(for:window){ response in
    guard response == .OK,let url=panel.url else{return}
    NSWorkspace.shared.open(url)
   }
  case "churchCalendar":
   churchCalendar(message.body)
  case "loginItem":
   if let body = message.body as? [String:Any], let action = body["action"] as? String { loginItem(action) }
  case "quitForUpdate":
   // The update reopens the app at once: a shift under way simply carries on, so only downloads and a clock change
   // not yet saved are asked about. decideQuit takes its own copy of updating, so it is reset here whatever happens
   // (a cancelled quit, or one already being asked): a later quit asks about the clock again.
   updating=true
   NSApp.terminate(nil)
   updating=false
  default:
   return
  }
 }
 func present(_ panel:NSOpenPanel,callback:String) {
  panel.beginSheetModal(for:window){ response in
   guard response == .OK,let path=panel.url?.path,let data=try? JSONSerialization.data(withJSONObject:[path]),let json=String(data:data,encoding:.utf8) else{return}
   self.web.evaluateJavaScript("window."+callback+"("+json+"[0])",completionHandler:nil)
  }
 }
 // ---- Closing the window and quitting: one decision for downloads and the time clock ----
 // The red button and Quit ask the same single question (never two in a row): a download in progress, and/or a
 // shift still running (window.vfClockQuit in assets/clockview.js: Clock Out, Leave Running or Cancel). Clock Out
 // closes only once the page confirms the save; if it fails the window stays, with Retry on the clock. Cancel
 // leaves everything as it was. Nothing is ever punched on its own: not on sleep, inactivity, quit or shutdown.
 // The local clock is only this Mac's record, never evidence of what Jibble holds.
 private var quitConfirmed=false        // the user chose to quit: the close and the terminate after it ask nothing more
 private var quitDecision:((Bool)->Void)?   // the question being asked (or the clock saving): answered exactly once
 private var quitRound=0
 private var quitAnswered=0             // the round the page answered (so its 5 s limit no longer applies)
 private var poweringOff=false
 private var updating=false
 func windowShouldClose(_ sender:NSWindow)->Bool {
  if quitConfirmed || poweringOff { return true }
  if quitDecision != nil { return false }
  decideQuit { quit in
   guard quit else { return }
   self.quitConfirmed=true
   self.window.close()   // the last window: applicationShouldTerminate follows, and asks nothing more
  }
  return false
 }
 func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{return true}
 func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
  if quitConfirmed || poweringOff || systemIsQuitting() { return .terminateNow }
  // Already asking (the window's close question is open): that one decides.
  if quitDecision != nil { return .terminateCancel }
  decideQuit { quit in
   if quit { self.quitConfirmed=true }
   NSApp.reply(toApplicationShouldTerminate:quit)
  }
  return .terminateLater
 }
 // Log out, restart or shut down asked for the quit (the Apple event's reason): quit at once.
 private func systemIsQuitting()->Bool {
  func code(_ text:String)->UInt32 { var n:UInt32=0; for byte in text.utf8 { n = n << 8 | UInt32(byte) }; return n }
  guard let event=NSAppleEventManager.shared().currentAppleEvent, event.eventID == code("quit"),
        let reason=event.attributeDescriptor(forKeyword:code("why?"))?.enumCodeValue else { return false }
  return ["logo","rlgo","rrst","rest","rsdn","shut"].map(code).contains(reason)
 }
 private func finishQuit(_ quit:Bool) {
  guard let done=quitDecision else { return }
  quitDecision=nil
  if !quit { updating=false }
  done(quit)
 }
 // Whether the clock's question is about a change not yet on disk (unsaved, or still saving), not just a shift
 // running. Older pages say so only by the words of the unsaved question.
 static func clockNotSaved(_ clock:[String:Any]) -> Bool {
  clock["unsaved"] as? Bool == true || clock["saving"] as? Bool == true || clock["leave"] as? String == "Quit Without Saving"
 }
 private func decideQuit(_ done:@escaping (Bool)->Void) {
  quitDecision=done
  quitRound+=1
  let round=quitRound
  let update=updating
  // No answer from the page in time (it hung or is gone): quit as if there were nothing to ask, so a stuck page
  // can never hold up Quit or an update. An answer that came in time is never cut short: its question may be open.
  DispatchQueue.main.asyncAfter(deadline:.now()+5) { [weak self] in
   guard let self=self, self.quitRound == round, self.quitAnswered != round else { return }
   self.finishQuit(true)
  }
  let ask="({downloads: window.downloadActive === true, clock: window.vfClockQuit ? window.vfClockQuit.check() : null})"
  web.evaluateJavaScript(ask) { value,_ in
   guard self.quitRound == round, self.quitDecision != nil else { return }   // already decided (timed out)
   self.quitAnswered=round
   let state=value as? [String:Any] ?? [:]
   let downloads=state["downloads"] as? Bool == true
   var asked=state["clock"] as? [String:Any]
   // For an update a running shift carries on (the app reopens at once): only a change not yet saved is asked.
   if update, let clock=asked, !Self.clockNotSaved(clock) { asked=nil }
   guard let clock=asked, let title=clock["title"] as? String else {
    if !downloads { self.finishQuit(true); return }
    let a=NSAlert();a.messageText="Cancel the current operation and quit?";a.informativeText="Unfinished downloads will not appear as completed files.";a.addButton(withTitle:"Keep open");a.addButton(withTitle:"Quit")
    self.finishQuit(a.runModal() == .alertSecondButtonReturn)
    return
   }
   let a=NSAlert()
   a.messageText=title
   a.informativeText=(clock["detail"] as? String ?? "")+(downloads ? "\n\nQuitting also stops the current download. Unfinished downloads will not appear as completed files." : "")
   a.addButton(withTitle:clock["save"] as? String ?? "Clock Out")
   a.addButton(withTitle:clock["leave"] as? String ?? "Leave Running")
   a.addButton(withTitle:"Cancel")
   switch a.runModal() {
   case .alertFirstButtonReturn:
    // Quit only once the page says the change is saved. No answer in time: stay open (the clock shows what happened).
    DispatchQueue.main.asyncAfter(deadline:.now()+10) { [weak self] in
     guard let self=self, self.quitRound == round else { return }
     self.finishQuit(false)
    }
    self.web.callAsyncJavaScript("return await window.vfClockQuit.save()",arguments:[:],in:nil,in:.page) { result in
     guard self.quitRound == round else { return }
     if case .success(let reply)=result, (reply as? [String:Any])?["ok"] as? Bool == true { self.finishQuit(true) }
     else { self.finishQuit(false) }
    }
   case .alertSecondButtonReturn:
    self.finishQuit(true)
   default:
    self.finishQuit(false)
   }
  }
 }
 func applicationWillTerminate(_ notification:Notification){
  helperStopping=true   // the helper's exit below is expected
  guard let helper = process, helper.isRunning else { return }
  // SIGTERM: server.py stops its FFmpeg / yt-dlp process groups and exits. If it hangs, SIGKILL so it can't linger.
  helper.terminate()
  let end = Date().addingTimeInterval(3)
  while helper.isRunning && Date() < end { usleep(50_000) }
  if helper.isRunning { kill(helper.processIdentifier, SIGKILL) }
 }
}
// Open at Login as a per-user LaunchAgent that runs "/usr/bin/open <this app>" at login ("open" on an app that's
// already running only brings it forward: never a second window or server). Not SMAppService: it knows an app by
// its code signature, and this app is ad-hoc signed, so every update is a new app to it while the updater swaps
// the bundle in place. SMAppService is only used to take back a 1.31/1.32 registration, so nothing is listed twice.
// Everything here runs on LoginAgent.queue, never the main thread.
enum LoginAgent {
 static let label = "ca.victoryfaith.media-tools.open-at-login"
 static let queue = DispatchQueue(label:"ca.victoryfaith.media-tools.login-item", qos:.userInitiated)
 struct Answer: Sendable { var status:String; var error:String }
 static var plistURL:URL {
  FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/LaunchAgents/\(label).plist")
 }
 static var service:String { "gui/\(getuid())/\(label)" }
 static func describe(_ error:Error) -> String {
  let e = error as NSError
  return "\(e.localizedDescription) (\(e.domain) \(e.code))"
 }
 // A copy macOS runs from a temporary place (App Translocation), or the updater's backup: never the one to open.
 static func temporary(_ path:String) -> Bool {
  path.contains("/AppTranslocation/") || path.contains("/updates/previous/")
 }
 @discardableResult static func launchctl(_ arguments:[String]) -> (code:Int32, output:String) {
  let run = Process(), out = Pipe()
  run.executableURL = URL(fileURLWithPath:"/bin/launchctl")
  run.arguments = arguments
  run.standardOutput = out
  run.standardError = FileHandle.nullDevice
  do { try run.run() } catch { return (-1, "") }
  let data = out.fileHandleForReading.readDataToEndOfFile()
  run.waitUntilExit()
  return (run.terminationStatus, String(decoding:data, as:UTF8.self))
 }
 // The app the installed agent opens, or nil when there's no (readable) agent.
 static func installedPath() -> String? {
  guard let data = try? Data(contentsOf:plistURL),
        let plist = try? PropertyListSerialization.propertyList(from:data, options:[], format:nil) as? [String:Any],
        let arguments = plist["ProgramArguments"] as? [String], arguments.count >= 2 else { return nil }
  return arguments[arguments.count - 1]
 }
 // Turned off under System Settings › General › Login Items › Allow in the Background.
 static func disabled() -> Bool {
  let text = launchctl(["print-disabled", "gui/\(getuid())"]).output
  return text.split(separator:"\n").contains { line in
   line.contains("\"\(label)\"") && (line.contains("=> disabled") || line.contains("=> true"))
  }
 }
 static func write(path:String, bundleID:String?) throws {
  var plist:[String:Any] = ["Label":label, "ProgramArguments":["/usr/bin/open", path],
                            "RunAtLoad":true, "LimitLoadToSessionType":"Aqua"]
  if let bundleID = bundleID { plist["AssociatedBundleIdentifiers"] = [bundleID] }
  try FileManager.default.createDirectory(at:plistURL.deletingLastPathComponent(), withIntermediateDirectories:true)
  try PropertyListSerialization.data(fromPropertyList:plist, format:.xml, options:0).write(to:plistURL, options:.atomic)
 }
 // Takes back an SMAppService registration from 1.31/1.32. Returns true if one was on (or waiting for approval).
 @discardableResult static func dropOldService() -> Bool {
  guard #available(macOS 13.0, *) else { return false }
  let old = SMAppService.mainApp
  let was = old.status == .enabled || old.status == .requiresApproval
  if old.status != .notRegistered { try? old.unregister() }
  return was
 }
 static func status(path:String) -> String {
  guard installedPath() == path else { return "notRegistered" }
  return disabled() ? "disabledInSettings" : "enabled"
 }
 // On launch: an agent left pointing at another copy (or an old SMAppService registration that was on) now opens
 // this one. Nothing is added if Open at Login wasn't on.
 static func repair(path:String, bundleID:String?) {
  let wasOn = dropOldService()
  guard !temporary(path) else { return }
  let installed = installedPath()
  let exists = FileManager.default.fileExists(atPath:plistURL.path)
  if (exists && installed != path) || (wasOn && !exists) { try? write(path:path, bundleID:bundleID) }
 }
 static func perform(_ action:String, path:String, bundleID:String?) -> Answer {
  var problem = ""
  switch action {
  case "enable":
   if temporary(path) {
    return Answer(status:status(path:path), error:"Media Tools is running from a temporary copy, so macOS can’t open it at login. Move Media Tools to the Applications folder, open it from there and turn this on again.")
   }
   dropOldService()
   do {
    try write(path:path, bundleID:bundleID)
    // Clears an earlier "off" from Login Items. Not loaded now: RunAtLoad would open the app again right away.
    launchctl(["enable", service])
   } catch {
    problem = "Couldn’t save the login item: \(describe(error))"
   }
  case "disable":
   launchctl(["bootout", service])   // usually not loaded: an error here means nothing
   dropOldService()
   if FileManager.default.fileExists(atPath:plistURL.path) {
    do { try FileManager.default.removeItem(at:plistURL) } catch { problem = "Couldn’t remove the login item: \(describe(error))" }
   }
  default:
   break
  }
  let now = status(path:path)
  if problem.isEmpty && action == "enable" && now == "notRegistered" { problem = "macOS didn’t turn on Open at Login." }
  if problem.isEmpty && action == "disable" && now != "notRegistered" { problem = "macOS didn’t turn off Open at Login." }
  return Answer(status:now, error:problem)
 }
}
@main struct MediaMain { @MainActor static func main() { let app=NSApplication.shared;let delegate=AppDelegate();app.delegate=delegate;app.setActivationPolicy(.regular);withExtendedLifetime(delegate) { app.run() } } }

import Cocoa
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
class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
 var window:NSWindow!; var web:WKWebView!; var process:Process?; var pipe:Pipe?; var initialPageLoaded=false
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
  let config=WKWebViewConfiguration();config.mediaTypesRequiringUserActionForPlayback=[];config.userContentController.add(self,name:"chooseFolder");config.userContentController.add(self,name:"chooseFile");config.userContentController.add(self,name:"openFolder");config.userContentController.add(self,name:"quitForUpdate")
  web=DropWebView(frame:.zero,configuration:config); web.navigationDelegate=self; web.underPageBackgroundColor=NSColor(white:0.13,alpha:1)
  window=NSWindow(contentRect:NSRect(x:0,y:0,width:1200,height:820),styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
  window.appearance=NSAppearance(named:.darkAqua);window.title="Media Tools";window.minSize=NSSize(width:760,height:620);window.collectionBehavior.insert(.fullScreenPrimary);window.contentView=web;window.center();window.makeKeyAndOrderFront(nil);NSApp.activate(ignoringOtherApps:true)
  // Home shows every panel in full screen: tell the page when the window goes in and out.
  NotificationCenter.default.addObserver(forName:NSWindow.didEnterFullScreenNotification,object:window,queue:.main){ [weak self] _ in self?.tellFullScreen(true) }
  NotificationCenter.default.addObserver(forName:NSWindow.didExitFullScreenNotification,object:window,queue:.main){ [weak self] _ in self?.tellFullScreen(false) }
  guard let root=Bundle.main.resourceURL else{return}
  let p=Process();process=p;p.executableURL=root.appendingPathComponent("python/bin/python3");p.arguments=[root.appendingPathComponent("tool/server.py").path,"--no-browser"]
  var env=ProcessInfo.processInfo.environment;env["PYTHONHOME"]=root.appendingPathComponent("python").path;env["PYTHONDONTWRITEBYTECODE"]="1";p.environment=env
  let out=Pipe();pipe=out;p.standardOutput=out
  let logDirectory = env["VF_STORAGE"].map { URL(fileURLWithPath:$0,isDirectory:true) }
    ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Logs",isDirectory:true)
  try? FileManager.default.createDirectory(at:logDirectory,withIntermediateDirectories:true)
  let log=logDirectory.appendingPathComponent("VF Media Downloader Redesign.log")
  FileManager.default.createFile(atPath:log.path,contents:nil);p.standardError=try? FileHandle(forWritingTo:log)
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
 func showStartupError(_ message: String) {
  let alert = NSAlert()
  alert.messageText = "Could not start Media Tools"
  alert.informativeText = message
  alert.runModal()
 }
 func openInitialPage(_ url: URL) {
  web.load(URLRequest(url:url))
  DispatchQueue.main.asyncAfter(deadline:.now()+5) { [weak self] in
   guard let self = self, !self.initialPageLoaded else { return }
   self.web.load(URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData))
  }
 }
 func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
  initialPageLoaded = true
  tellFullScreen(window.styleMask.contains(.fullScreen))
 }
 func tellFullScreen(_ on: Bool) {
  web.evaluateJavaScript("window.vf && window.vf.setFullScreen && window.vf.setFullScreen(\(on))", completionHandler: nil)
 }
 func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
  if navigationAction.targetFrame == nil,let url=navigationAction.request.url{NSWorkspace.shared.open(url);decisionHandler(.cancel);return}
  if navigationAction.targetFrame?.isMainFrame == true,let url=navigationAction.request.url,url.host != "127.0.0.1"{NSWorkspace.shared.open(url);decisionHandler(.cancel);return}
  decisionHandler(.allow)
 }
 func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage) {
  guard message.frameInfo.isMainFrame,message.frameInfo.request.url?.host == "127.0.0.1" else{return}
  switch message.name {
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
  case "quitForUpdate":
   NSApp.terminate(nil)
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
 func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{return true}
 func applicationShouldTerminate(_ sender:NSApplication)->NSApplication.TerminateReply {
  web.evaluateJavaScript("window.downloadActive === true") { value,error in
   if value as? Bool == true {let a=NSAlert();a.messageText="Cancel the current operation and quit?";a.informativeText="Unfinished downloads will not appear as completed files.";a.addButton(withTitle:"Keep open");a.addButton(withTitle:"Quit");NSApp.reply(toApplicationShouldTerminate:a.runModal() == .alertSecondButtonReturn)}else{NSApp.reply(toApplicationShouldTerminate:true)}
  };return .terminateLater
 }
 func applicationWillTerminate(_ notification:Notification){if process?.isRunning == true { process?.terminate() }}
}
let app=NSApplication.shared;let delegate=AppDelegate();app.delegate=delegate;app.setActivationPolicy(.regular);app.run()

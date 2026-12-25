// Real mouse input and a look at what is on screen, for the test in a real Orca. It is compiled and run
// only on a throwaway CI machine. Everything it prints is JSON.
//   input facts                    the permissions this process has, and the screen
//   input move <x> <y>
//   input click <x> <y>
//   input drag <x1> <y1> <x2> <y2>
//   input ax <app name>            the app's accessibility tree, as a flat list
import AppKit
import ApplicationServices

func say(_ value: Any) {
  let data = try! JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
  print(String(data: data, encoding: .utf8)!)
}

func post(_ type: CGEventType, _ point: CGPoint, clicks: Int64 = 1) {
  let event = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: type,
                      mouseCursorPosition: point, mouseButton: .left)!
  event.setIntegerValueField(.mouseEventClickState, value: clicks)
  event.post(tap: .cghidEventTap)
}

func pause(_ seconds: Double) { Thread.sleep(forTimeInterval: seconds) }

func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
  var value: CFTypeRef?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

var rows: [[String: Any]] = []

func walk(_ element: AXUIElement, _ depth: Int) {
  if rows.count >= 3000 || depth > 25 { return }
  var row: [String: Any] = ["depth": depth]
  for name in ["AXRole", "AXSubrole", "AXTitle", "AXValue", "AXDescription", "AXFilename"] {
    if let text = attribute(element, name) as? String, !text.isEmpty { row[name] = String(text.prefix(200)) }
  }
  if let url = attribute(element, "AXURL") as? URL { row["AXURL"] = url.path }
  var point = CGPoint.zero
  var size = CGSize.zero
  if let value = attribute(element, "AXPosition"), AXValueGetValue(value as! AXValue, .cgPoint, &point) {
    row["x"] = Double(point.x)
    row["y"] = Double(point.y)
  }
  if let value = attribute(element, "AXSize"), AXValueGetValue(value as! AXValue, .cgSize, &size) {
    row["w"] = Double(size.width)
    row["h"] = Double(size.height)
  }
  rows.append(row)
  // The pages inside Orca are read through the protocol; their tree here would only crowd out the dialogs.
  if row["AXRole"] as? String == "AXWebArea" { return }
  for child in (attribute(element, "AXChildren") as? [AXUIElement]) ?? [] { walk(child, depth + 1) }
}

let arguments = Array(CommandLine.arguments.dropFirst())
let numbers = arguments.dropFirst().compactMap { Double($0) }

switch arguments.first {
case "facts":
  let bounds = CGDisplayBounds(CGMainDisplayID())
  say([
    "accessibility": AXIsProcessTrusted(),
    "postEvents": CGPreflightPostEventAccess(),
    "screenCapture": CGPreflightScreenCaptureAccess(),
    "screenWidth": Double(bounds.width),
    "screenHeight": Double(bounds.height),
  ])
case "move" where numbers.count == 2:
  post(.mouseMoved, CGPoint(x: numbers[0], y: numbers[1]))
  say(["moved": numbers])
case "click" where numbers.count == 2:
  let point = CGPoint(x: numbers[0], y: numbers[1])
  post(.mouseMoved, point)
  pause(0.2)
  post(.leftMouseDown, point)
  pause(0.08)
  post(.leftMouseUp, point)
  say(["clicked": numbers])
case "drag" where numbers.count == 4:
  let from = CGPoint(x: numbers[0], y: numbers[1])
  let to = CGPoint(x: numbers[2], y: numbers[3])
  post(.mouseMoved, from)
  pause(0.3)
  post(.leftMouseDown, from)
  pause(0.8)
  // Small steps first, so the system takes it for a drag, then across, then a rest over the target.
  for step in 1...8 {
    post(.leftMouseDragged, CGPoint(x: from.x + CGFloat(step) * 3, y: from.y + CGFloat(step) * 2))
    pause(0.03)
  }
  let start = CGPoint(x: from.x + 24, y: from.y + 16)
  for step in 1...60 {
    let part = CGFloat(step) / 60
    post(.leftMouseDragged, CGPoint(x: start.x + (to.x - start.x) * part, y: start.y + (to.y - start.y) * part))
    pause(0.02)
  }
  for step in 0..<20 {
    post(.leftMouseDragged, CGPoint(x: to.x + CGFloat(step % 2), y: to.y))
    pause(0.05)
  }
  post(.leftMouseUp, to)
  say(["dragged": numbers])
case "ax" where arguments.count == 2:
  guard let app = NSWorkspace.shared.runningApplications.first(where: { $0.localizedName == arguments[1] }) else {
    say(["error": "not running", "running": NSWorkspace.shared.runningApplications.compactMap { $0.localizedName }])
    exit(1)
  }
  walk(AXUIElementCreateApplication(app.processIdentifier), 0)
  say(rows)
default:
  say(["error": "unknown command", "arguments": arguments])
  exit(2)
}

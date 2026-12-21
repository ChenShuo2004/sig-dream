import AppKit
import CoreGraphics

// A Dock entry or a healthy helper alone cannot prove that ShipIt reopened the UI.
let pid = pid_t(CommandLine.arguments[1])!
let expected = URL(fileURLWithPath: CommandLine.arguments[2]).resolvingSymlinksInPath()
guard let app = NSRunningApplication(processIdentifier: pid),
      app.executableURL?.resolvingSymlinksInPath().path == expected.path else { exit(1) }
if CommandLine.arguments[3] == "Close" { exit(app.terminate() ? 0 : 2) }
guard let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                kCGNullWindowID) as? [[String: Any]],
      windows.contains(where: {
        ($0[kCGWindowOwnerPID as String] as? Int32) == pid &&
        ($0[kCGWindowLayer as String] as? Int) == 0
      }) else { exit(1) }

import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui

// Microphone button for gemini-dictate. Left click opens the panel, right click switches dictation
// on or off. The state comes from a small file gemini-dictate writes, so nothing runs while idle.
BarWidget {
  id: root
  moduleName: "afshinjalili.gemini-dictate"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  property string status: "idle" // idle | recording | working | error | off

  function read(text) {
    try {
      var s = JSON.parse(text).state
      status = ["idle", "recording", "working", "error", "off"].indexOf(s) !== -1 ? s : "idle"
    } catch (e) { status = "idle" }
  }
  // The installer links the command into ~/.local/bin; a package puts it on the PATH.
  function call(args) { root.bar.run('PATH="$HOME/.local/bin:$PATH" gemini-dictate ' + args) }

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  FileView {
    id: file
    path: Quickshell.env("XDG_RUNTIME_DIR") + "/gemini-dictate.status"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.read(text())
  }
  // The file is missing after a reboot; `status` writes it. This also catches a stale state.
  Process {
    command: ["sh", "-c", 'PATH="$HOME/.local/bin:$PATH" gemini-dictate status']
    running: true
    onExited: file.reload()
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.status === "off" ? "\u{F036D}" : "\u{F036C}"
    active: root.status === "recording" || root.status === "error"
    opacity: root.status === "off" ? 0.5 : 1
    tooltipText: strings.t(root.status)
    onPressed: function(mouseButton) { root.call(mouseButton === Qt.RightButton ? "enabled toggle" : "panel") }

    SequentialAnimation on opacity {
      running: root.status === "working" && Style.duration(1) > 0
      loops: Animation.Infinite
      NumberAnimation { to: 0.45; duration: 600; easing.type: Easing.InOutSine }
      NumberAnimation { to: 1; duration: 600; easing.type: Easing.InOutSine }
      onStopped: button.opacity = Qt.binding(function() { return root.status === "off" ? 0.5 : 1 })
    }
  }
}

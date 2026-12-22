// gemini-dictate overlay: a small pill at the bottom of the focused screen that shows what the
// dictation is doing (listening with a live level meter and transcript, transcribing, cleaning up,
// pasted, or an error). Run by gemini-dictate itself with Quickshell (`qs -n -p overlay.qml`);
// it serves a Unix socket at $XDG_RUNTIME_DIR/gemini-dictate-ui.sock and reads JSON lines:
//   {"t":"state","s":"listening|transcribing|cleaning|done|error|cancelled","msg":"..."}
//   {"t":"level","v":0..1}      {"t":"text","v":"live transcript tail"}
// Several dictations can be connected at once (a new one while the last is still cleaning up);
// the newest one is shown. It never takes focus or clicks, and quits after 15 idle minutes.
import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import Quickshell.Hyprland

ShellRoot {
  id: root

  property var clients: []          // connected handler objects, oldest first
  property var current: null        // the one on screen
  property string state: "hidden"   // listening | transcribing | cleaning | done | error | cancelled | hidden
  property string message: ""
  property string liveText: ""
  property real level: 0
  property bool shown: false

  function pick() {
    var c = clients.length ? clients[clients.length - 1] : null
    current = c
    if (c) { state = c.st; message = c.msg; liveText = c.text; shown = state !== "hidden"; hideTimer.stop(); if (c.st === "done" || c.st === "error" || c.st === "cancelled") hideTimer.restart() }
  }
  function update(c) { if (c === current) pick() }
  function addClient(c) { clients = clients.concat([c]); idle.stop(); pick() }
  function dropClient(c) {
    var i = clients.indexOf(c); if (i < 0) return
    var rest = clients.slice(); rest.splice(i, 1); clients = rest
    if (c === current) {
      if (clients.length) pick()
      else { current = null; if (state === "done" || state === "error" || state === "cancelled") hideTimer.restart(); else shown = false }
    }
    if (!clients.length) idle.restart()
  }

  Timer { id: hideTimer; interval: root.state === "error" || (root.state === "done" && root.message) ? 2600 : 900; onTriggered: root.shown = false }
  Timer { id: idle; interval: 15 * 60 * 1000; running: true; onTriggered: if (!root.clients.length) Qt.quit() }

  SocketServer {
    active: true
    path: Quickshell.env("XDG_RUNTIME_DIR") + "/gemini-dictate-ui.sock"
    handler: Socket {
      id: client
      property string st: "listening"
      property string msg: ""
      property string text: ""
      property bool registered: false
      Component.onCompleted: { registered = true; root.addClient(client) }
      Component.onDestruction: if (registered) root.dropClient(client)
      onConnectedChanged: if (!connected && registered) { registered = false; root.dropClient(client) }
      parser: SplitParser {
        onRead: function(line) {
          var m; try { m = JSON.parse(line) } catch (e) { return }
          if (m.t === "level") { if (client === root.current) root.level = Math.max(0, Math.min(1, m.v)); return }
          if (m.t === "text") client.text = m.v || ""
          else if (m.t === "state") { client.st = m.s; client.msg = m.msg || "" }
          root.update(client)
        }
      }
    }
  }

  readonly property color accent: state === "listening" ? "#ff5f57" : state === "done" ? "#4cd27a"
                                 : state === "error" ? "#ff6b6b" : state === "cancelled" ? "#9aa0a6" : "#8ab4ff"

  PanelWindow {
    id: win
    screen: {
      var name = Hyprland.focusedMonitor ? Hyprland.focusedMonitor.name : ""
      for (var i = 0; i < Quickshell.screens.length; i++) if (Quickshell.screens[i].name === name) return Quickshell.screens[i]
      return Quickshell.screens[0]
    }
    visible: root.shown || pill.opacity > 0.01
    anchors.bottom: true
    margins.bottom: 56
    implicitWidth: 560
    implicitHeight: 64
    color: "transparent"
    exclusionMode: ExclusionMode.Ignore
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.namespace: "gemini-dictate"
    WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
    mask: Region {}

    Rectangle {
      id: pill
      anchors.horizontalCenter: parent.horizontalCenter
      anchors.bottom: parent.bottom
      height: 44
      width: Math.min(parent.width, row.implicitWidth + 28)
      radius: height / 2
      color: "#f2151517"
      border.width: 1
      border.color: Qt.rgba(root.accent.r, root.accent.g, root.accent.b, 0.45)
      opacity: root.shown ? 1 : 0
      scale: root.shown ? 1 : 0.92
      Behavior on opacity { NumberAnimation { duration: 160; easing.type: Easing.OutCubic } }
      Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutBack } }
      Behavior on width { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }
      Behavior on border.color { ColorAnimation { duration: 200 } }

      Row {
        id: row
        anchors.centerIn: parent
        spacing: 10

        // Left glyph: level bars while listening, spinner while working, check / cross at the end.
        Item {
          width: 34; height: 24
          anchors.verticalCenter: parent.verticalCenter

          Row {
            anchors.centerIn: parent
            spacing: 3
            visible: root.state === "listening"
            Repeater {
              model: 5
              Rectangle {
                required property int index
                readonly property real shape: [0.55, 0.8, 1.0, 0.8, 0.55][index]
                property real jitter: 0
                width: 4; radius: 2
                anchors.verticalCenter: parent.verticalCenter
                color: root.accent
                height: 4 + 18 * Math.min(1, Math.max(0.08, root.level) * shape * (0.75 + jitter))
                Behavior on height { NumberAnimation { duration: 70 } }
                Timer { interval: 90 + index * 17; running: root.state === "listening" && root.shown; repeat: true
                        onTriggered: parent.jitter = Math.random() * 0.5 }
              }
            }
          }

          Item {
            anchors.centerIn: parent
            width: 20; height: 20
            visible: root.state === "transcribing" || root.state === "cleaning"
            Repeater {
              model: 8
              Rectangle {
                required property int index
                x: 10 + 7 * Math.cos(index * Math.PI / 4) - 2
                y: 10 + 7 * Math.sin(index * Math.PI / 4) - 2
                width: 4; height: 4; radius: 2
                color: root.accent
                opacity: 0.25 + 0.75 * (((index - spin.step) % 8 + 8) % 8) / 7
              }
            }
            Timer { id: spin; property int step: 0; interval: 80; repeat: true; running: parent.visible && root.shown; onTriggered: step = (step + 1) % 8 }
          }

          Text {
            anchors.centerIn: parent
            visible: root.state === "done" || root.state === "error" || root.state === "cancelled"
            text: root.state === "done" ? "✓" : "✕"
            color: root.accent
            font.pixelSize: 20; font.bold: true
          }
        }

        Text {
          id: label
          anchors.verticalCenter: parent.verticalCenter
          readonly property string fallback: ({ listening: "Listening…", transcribing: "Transcribing…", cleaning: "Cleaning up…",
                                                done: "Pasted", error: "Failed", cancelled: "Cancelled" })[root.state] || ""
          text: root.message || (root.state === "listening" || root.state === "transcribing" ? (root.liveText || fallback) : fallback)
          color: root.message && root.state === "error" ? "#ffd0d0" : "#ececec"
          font.pixelSize: 15
          elide: Text.ElideMiddle
          width: Math.min(implicitWidth, 470)
          maximumLineCount: 1
          textFormat: Text.PlainText
        }
      }

    }
  }
}

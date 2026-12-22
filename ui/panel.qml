// gemini-dictate panel: recent dictations, custom words and settings. `gemini-dictate panel` starts
// it or tells the running one to open or close. All data comes from `gemini-dictate state` and all
// changes go through the command line, so this file holds no logic of its own. Works on any
// compositor with layer-shell; uses the Omarchy theme's colors when there is one. Quits after 15
// minutes out of sight.
import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import Quickshell.Hyprland

ShellRoot {
  id: root

  property bool open: true
  property var info: ({ state: "idle", hasKey: true, settings: [], words: [], langs: [], history: [], limits: { days: 7, max: 50 }, version: "" })
  property bool loaded: false
  property int tab: 0
  property string search: ""
  property string flash: ""       // short message in the footer
  property bool flashBad: false
  property string copiedId: ""
  property var retrying: ({})
  property bool confirmClear: false
  property double now: Date.now()

  readonly property var cli: [Quickshell.env("GEMINI_DICTATE_NODE") || "node", Quickshell.env("GEMINI_DICTATE_SELF")]
  readonly property bool enabledOn: { var s = find("enabled"); return !s || s.on }

  function find(name) { for (var i = 0; i < info.settings.length; i++) if (info.settings[i].name === name) return info.settings[i]; return null }
  function say(msg, bad) { flash = msg; flashBad = bad === true; flashTimer.restart() }
  function show() { open = true; tab = 0; input.text = ""; list.currentIndex = 0; list.positionViewAtBeginning(); confirmClear = false; now = Date.now(); refresh(); quitTimer.stop() }
  function hide() { open = false; quitTimer.restart() }
  function toggle() { open ? hide() : show() }
  function refresh() { if (loader.running) loader.again = true; else loader.running = true }

  // Run a command, then reload. Arguments are passed as a list, never through a shell.
  function act(args, done) {
    var p = action.createObject(root, { command: cli.concat(args) })
    p.done = done || null
    p.running = true
  }
  function copy(e) { if (!e || !e.text) return; act(["history", "copy", e.id], function() { copiedId = e.id; copiedTimer.restart() }) }
  function paste(e) { if (!e || !e.text) return; hide(); act(["history", "paste", e.id]) }
  function retry(e) {
    var r = Object.assign({}, retrying); r[e.id] = true; retrying = r
    act(["history", "retry", e.id], function() { var r = Object.assign({}, retrying); delete r[e.id]; retrying = r })
  }

  // The same folding as `searchable` in lib/history.mjs.
  function fold(s) { return String(s).toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌‍]/g, " ").replace(/\s+/g, " ").trim() }
  readonly property var visibleHistory: {
    var q = fold(search)
    return info.history.filter(function(e) { return !q || fold(e.text + " " + (e.raw || "") + " " + e.app).indexOf(q) !== -1 })
  }
  function when(ts) {
    var mins = Math.floor((now - ts) / 60000), d = new Date(ts), t = Qt.formatTime(d, "hh:mm")
    if (mins < 1) return "just now"
    if (mins < 60) return mins + " min ago"
    var day = new Date(now); day.setHours(0, 0, 0, 0)
    if (ts >= day.getTime()) return "today " + t
    day.setDate(day.getDate() - 1)
    if (ts >= day.getTime()) return "yesterday " + t
    return Qt.formatDate(d, "ddd d MMM") + " " + t
  }
  function appName(cls) { // org.telegram.desktop -> telegram
    var parts = String(cls || "").split(".")
    if (parts.length > 2 && parts[parts.length - 1].toLowerCase() === "desktop") parts.pop()
    return parts[parts.length - 1]
  }

  onOpenChanged: if (open) input.forceActiveFocus()

  IpcHandler { target: "panel"; function toggle(): void { root.toggle() } }
  Timer { id: quitTimer; interval: 15 * 60 * 1000; onTriggered: Qt.quit() }
  Timer { id: flashTimer; interval: 4000; onTriggered: root.flash = "" }
  Timer { interval: 4000; running: root.confirmClear; onTriggered: root.confirmClear = false }
  Timer { id: copiedTimer; interval: 1500; onTriggered: root.copiedId = "" }
  Timer { interval: 30000; running: root.open; repeat: true; onTriggered: root.now = Date.now() }

  Process {
    id: loader
    property bool again: false
    command: root.cli.concat(["state"])
    running: true
    stdout: StdioCollector {
      onStreamFinished: { try { root.info = JSON.parse(text); root.loaded = true } catch (e) { root.say("Couldn't read the data from gemini-dictate", true) } }
    }
    onExited: if (again) { again = false; Qt.callLater(root.refresh) }
  }
  Component {
    id: action
    Process {
      id: proc
      property var done: null
      stderr: StdioCollector { id: errors }
      onExited: function(code) {
        if (code !== 0) root.say(errors.text.trim().split("\n")[0] || "That didn't work", true)
        if (done) done(code)
        root.refresh()
        proc.destroy(1000)
      }
    }
  }
  // Changes whenever a dictation starts, stops or finishes.
  FileView {
    path: Quickshell.env("XDG_RUNTIME_DIR") + "/gemini-dictate.status"
    watchChanges: true; printErrors: false
    onFileChanged: { reload(); if (root.open) root.refresh() }
  }

  // ------------------------------------------------------------------ colors
  QtObject {
    id: theme
    property var c: ({})
    function pick(name, fallback) { return c[name] || fallback }
    readonly property color bg: pick("background", "#1b1b1f")
    readonly property color fg: pick("foreground", "#ececf0")
    readonly property color accent: pick("accent", "#7aa2f7")
    readonly property color bad: pick("red", "#ff6b6b")
    readonly property color dim: Qt.rgba(fg.r, fg.g, fg.b, 0.66)
    readonly property color line: Qt.rgba(fg.r, fg.g, fg.b, 0.13)
    readonly property color soft: Qt.rgba(fg.r, fg.g, fg.b, 0.06)
    readonly property color softer: Qt.rgba(fg.r, fg.g, fg.b, 0.12)
    // Text on the accent color: whichever of black and white stands out more.
    readonly property color onAccent: 0.2126 * accent.r + 0.7152 * accent.g + 0.0722 * accent.b > 0.5 ? "#101010" : "#ffffff"
  }
  FileView {
    path: (Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state") + "/omarchy/current/theme/colors.toml"
    watchChanges: true; printErrors: false
    onFileChanged: reload()
    onLoaded: {
      var out = {}, re = /^\s*(\w+)\s*=\s*"(#[0-9a-fA-F]{6})"/gm, m
      while ((m = re.exec(text())) !== null) out[m[1]] = m[2]
      theme.c = out
    }
  }

  // ------------------------------------------------------------------ parts
  component Label: Text { color: theme.fg; font.pixelSize: 14; textFormat: Text.PlainText }

  component Btn: Rectangle {
    id: btn
    property string text
    property bool danger: false
    property bool primary: false
    signal clicked()
    implicitWidth: btnLabel.implicitWidth + 20; implicitHeight: 28; radius: 7
    color: primary ? theme.accent : area.containsMouse ? theme.softer : theme.soft
    opacity: enabled ? 1 : 0.5
    Label { id: btnLabel; anchors.centerIn: parent; text: btn.text; font.pixelSize: 13; color: btn.primary ? theme.onAccent : btn.danger ? theme.bad : theme.fg }
    MouseArea { id: area; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: btn.clicked() }
  }

  component Toggle: Rectangle {
    id: sw
    property bool on: false
    signal clicked()
    implicitWidth: 40; implicitHeight: 22; radius: 11
    color: on ? theme.accent : theme.softer
    border.width: on ? 0 : 1; border.color: theme.line
    opacity: enabled ? 1 : 0.45
    Behavior on color { ColorAnimation { duration: 120 } }
    Rectangle {
      width: 16; height: 16; radius: 8; anchors.verticalCenter: parent.verticalCenter
      x: sw.on ? parent.width - 19 : 3; color: sw.on ? theme.onAccent : theme.dim
      Behavior on x { NumberAnimation { duration: 120; easing.type: Easing.OutCubic } }
    }
    MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: sw.clicked() }
  }

  // ------------------------------------------------------------------ window
  PanelWindow {
    id: win
    screen: {
      var name = Hyprland.focusedMonitor ? Hyprland.focusedMonitor.name : ""
      for (var i = 0; i < Quickshell.screens.length; i++) if (Quickshell.screens[i].name === name) return Quickshell.screens[i]
      return Quickshell.screens[0]
    }
    visible: root.open
    anchors { top: true; bottom: true; left: true; right: true } // covers the screen, so a click anywhere else closes it
    color: "transparent"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.namespace: "gemini-dictate-panel"
    WlrLayershell.keyboardFocus: root.open ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None

    MouseArea { anchors.fill: parent; onClicked: root.hide() }

    Rectangle {
      id: card
      anchors { top: parent.top; right: parent.right; margins: 10 }
      width: Math.min(460, parent.width - 20)
      height: Math.min(620, parent.height - 20)
      radius: 14; color: theme.bg; border.width: 1; border.color: theme.line
      MouseArea { anchors.fill: parent } // clicks inside don't close it

      // Header: what it's doing, and the main switch.
      Item {
        id: header
        anchors { top: parent.top; left: parent.left; right: parent.right; margins: 16 }
        height: 40
        Column {
          anchors.verticalCenter: parent.verticalCenter; spacing: 2
          Label { text: "Dictation"; font.pixelSize: 17; font.bold: true }
          Label {
            font.pixelSize: 13
            color: root.info.state === "recording" || !root.info.hasKey ? theme.bad : theme.dim
            text: !root.info.hasKey ? "No API key yet. Run: gemini-dictate doctor"
                : ({ recording: "Listening…", working: "Transcribing…", off: "Off. The dictation key does nothing" })[root.info.state] || "Ready"
          }
        }
        Toggle {
          anchors { right: parent.right; verticalCenter: parent.verticalCenter }
          on: root.enabledOn; enabled: root.loaded && !(root.find("enabled") || {}).locked
          onClicked: root.act(["enabled", root.enabledOn ? "off" : "on"])
        }
      }

      Row {
        id: tabs
        anchors { top: header.bottom; left: parent.left; topMargin: 12; leftMargin: 16 }
        spacing: 6
        Repeater {
          model: ["Recent", "Words", "Settings"]
          Rectangle {
            required property string modelData
            required property int index
            width: tabLabel.implicitWidth + 24; height: 30; radius: 8
            color: root.tab === index ? theme.softer : "transparent"
            Label { id: tabLabel; anchors.centerIn: parent; text: parent.modelData; color: root.tab === parent.index ? theme.fg : theme.dim; font.bold: root.tab === parent.index }
            MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: root.tab = parent.index }
          }
        }
      }

      // One text box for all tabs: search, a new word, or the languages.
      Rectangle {
        id: field
        anchors { top: tabs.bottom; left: parent.left; right: parent.right; topMargin: 12; leftMargin: 16; rightMargin: 16 }
        height: visible ? 36 : 0
        visible: root.tab < 2
        radius: 8; color: theme.soft; border.width: 1; border.color: input.activeFocus ? theme.accent : theme.line
        clip: true
        TextInput {
          id: input
          anchors { left: parent.left; right: add.visible ? add.left : parent.right; verticalCenter: parent.verticalCenter; leftMargin: 12; rightMargin: 10 }
          color: theme.fg; font.pixelSize: 14; selectByMouse: true; selectionColor: theme.accent; selectedTextColor: theme.onAccent
          maximumLength: 80; focus: true
          onTextChanged: if (root.tab === 0) { root.search = text; list.currentIndex = 0 }
          Label { visible: !input.text; text: root.tab === 0 ? "Search" : "Add a name or term, spelled the way you want it"; color: theme.dim }
          Keys.onPressed: function(ev) {
            var ctrl = ev.modifiers & Qt.ControlModifier, shift = ev.modifiers & Qt.ShiftModifier, enter = ev.key === Qt.Key_Return || ev.key === Qt.Key_Enter
            ev.accepted = true
            if (ev.key === Qt.Key_Escape) { if (input.text) input.text = ""; else root.hide() }
            else if (ev.key === Qt.Key_Tab) root.tab = (root.tab + 1) % 3
            else if (ev.key === Qt.Key_Backtab) root.tab = (root.tab + 2) % 3
            else if (root.tab === 0 && ev.key === Qt.Key_Down) list.incrementCurrentIndex()
            else if (root.tab === 0 && ev.key === Qt.Key_Up) list.decrementCurrentIndex()
            else if (root.tab === 0 && enter) { var e = root.visibleHistory[list.currentIndex]; shift || ctrl ? root.paste(e) : root.copy(e) }
            else if (root.tab === 1 && enter) root.addWord()
            else ev.accepted = false
          }
        }
        Btn { id: add; visible: root.tab === 1; anchors { right: parent.right; rightMargin: 4; verticalCenter: parent.verticalCenter } text: "Add"; primary: true; enabled: input.text.trim() !== ""; onClicked: root.addWord() }
      }

      // ---------------------------------------------------------------- recent
      ListView {
        id: list
        visible: root.tab === 0
        anchors { top: field.bottom; left: parent.left; right: parent.right; bottom: footer.top; topMargin: 10; leftMargin: 16; rightMargin: 16; bottomMargin: 4 }
        clip: true; spacing: 6; boundsBehavior: Flickable.StopAtBounds
        currentIndex: 0; highlightMoveDuration: 80
        model: ScriptModel { values: root.visibleHistory; objectProp: "id" }
        delegate: Rectangle {
          id: item
          required property var modelData
          required property int index
          property bool original: false
          property bool expanded: false
          readonly property bool selected: ListView.isCurrentItem
          readonly property bool failed: modelData.status === "failed"
          readonly property bool busy: modelData.status === "processing" || root.retrying[modelData.id] === true
          readonly property bool copied: root.copiedId === modelData.id
          width: list.width; height: body.implicitHeight + 20; radius: 10
          color: selected ? theme.softer : theme.soft
          border.width: 1; border.color: copied ? theme.accent : "transparent"

          MouseArea { anchors.fill: parent; hoverEnabled: true; cursorShape: item.modelData.text ? Qt.PointingHandCursor : Qt.ArrowCursor
                      onPositionChanged: list.currentIndex = item.index; onClicked: root.copy(item.modelData) }
          Column {
            id: body
            anchors { left: parent.left; right: parent.right; top: parent.top; margins: 10; leftMargin: 12; rightMargin: 12 }
            spacing: 6
            Label {
              id: words
              width: parent.width; wrapMode: Text.Wrap; lineHeight: 1.15
              maximumLineCount: item.expanded ? 1000 : 3; elide: Text.ElideRight
              color: item.modelData.text ? theme.fg : item.failed ? theme.bad : theme.dim
              text: item.busy ? "Transcribing…" : item.modelData.text ? (item.original ? item.modelData.raw : item.modelData.text)
                  : "Not transcribed: " + (item.modelData.error || "unknown error")
            }
            Item {
              width: parent.width; height: 28
              Label {
                anchors { left: parent.left; right: buttons.visible ? buttons.left : parent.right; rightMargin: 8; verticalCenter: parent.verticalCenter }
                elide: Text.ElideRight; font.pixelSize: 12; color: item.copied ? theme.accent : theme.dim
                text: item.copied ? "Copied" : [root.when(item.modelData.ts), root.appName(item.modelData.app),
                      item.original ? "before cleanup" : "", item.modelData.status === "copied" ? "copied" : item.modelData.status === "ready" ? "not pasted" : ""].filter(Boolean).join("  ·  ")
              }
              Row {
                id: buttons
                visible: (item.selected || item.failed) && !item.busy
                anchors { right: parent.right; verticalCenter: parent.verticalCenter } spacing: 6
                Btn { visible: words.truncated || item.expanded; text: item.expanded ? "Less" : "More"; onClicked: item.expanded = !item.expanded }
                Btn { visible: !!item.modelData.raw; text: item.original ? "Cleaned" : "Original"; onClicked: item.original = !item.original }
                Btn { visible: !!item.modelData.text; text: "Paste"; onClicked: root.paste(item.modelData) }
                Btn { visible: item.failed && item.modelData.audio === true; text: "Retry"; onClicked: root.retry(item.modelData) }
                Btn { text: "Delete"; danger: true; onClicked: root.act(["history", "delete", item.modelData.id]) }
              }
            }
          }
        }
        Label {
          visible: root.loaded && list.count === 0
          anchors.centerIn: parent; width: parent.width - 40; horizontalAlignment: Text.AlignHCenter; wrapMode: Text.Wrap; color: theme.dim; lineHeight: 1.2
          text: root.search ? "Nothing matches “" + root.search + "”"
              : (root.find("history") || {}).on === false ? "History is off, so new dictations aren't saved.\nTurn it on in Settings."
              : "Nothing here yet.\nWhat you dictate will show up here."
        }
      }

      // ---------------------------------------------------------------- words
      Flickable {
        visible: root.tab === 1
        anchors { top: field.bottom; left: parent.left; right: parent.right; bottom: footer.top; topMargin: 12; leftMargin: 16; rightMargin: 16; bottomMargin: 4 }
        clip: true; contentHeight: flow.height; boundsBehavior: Flickable.StopAtBounds
        Flow {
          id: flow
          width: parent.width; spacing: 6
          Repeater {
            model: root.info.words
            Rectangle {
              id: chip
              required property string modelData
              width: Math.min(flow.width, chipText.implicitWidth + 40); height: 30; radius: 8; color: theme.soft
              Label { id: chipText; text: chip.modelData; elide: Text.ElideRight; anchors { left: parent.left; right: parent.right; leftMargin: 11; rightMargin: 29; verticalCenter: parent.verticalCenter } }
              Rectangle {
                anchors { right: parent.right; rightMargin: 4; verticalCenter: parent.verticalCenter } width: 22; height: 22; radius: 6
                color: removeArea.containsMouse ? theme.softer : "transparent"
                Label { anchors.centerIn: parent; text: "×"; font.pixelSize: 16; color: removeArea.containsMouse ? theme.bad : theme.dim }
                MouseArea { id: removeArea; anchors.fill: parent; hoverEnabled: true; cursorShape: Qt.PointingHandCursor; onClicked: root.act(["words", "remove", chip.modelData]) }
              }
            }
          }
        }
        Label { visible: root.loaded && !root.info.words.length; width: parent.width; topPadding: 60; horizontalAlignment: Text.AlignHCenter; wrapMode: Text.Wrap; color: theme.dim; lineHeight: 1.2
                text: "Add names Gemini gets wrong:\npeople, projects, tools and commands." }
      }

      // ---------------------------------------------------------------- settings
      Flickable {
        visible: root.tab === 2
        anchors { top: tabs.bottom; left: parent.left; right: parent.right; bottom: footer.top; topMargin: 10; leftMargin: 16; rightMargin: 16; bottomMargin: 4 }
        clip: true; contentHeight: settings.height; boundsBehavior: Flickable.StopAtBounds
        Column {
          id: settings
          width: parent.width
          Repeater {
            model: root.info.settings.filter(function(s) { return s.name !== "enabled" })
            Item {
              id: row
              required property var modelData
              width: settings.width; height: rowText.implicitHeight + 18
              Column {
                id: rowText
                anchors { left: parent.left; right: rowSwitch.left; rightMargin: 16; verticalCenter: parent.verticalCenter } spacing: 2
                Label { text: row.modelData.label }
                Label { width: parent.width; wrapMode: Text.Wrap; font.pixelSize: 12; color: theme.dim
                        text: row.modelData.locked ? "Set by an environment variable, so it can't be changed here" : row.modelData.help.charAt(0).toUpperCase() + row.modelData.help.slice(1) }
              }
              Toggle { id: rowSwitch; anchors { right: parent.right; verticalCenter: parent.verticalCenter } on: row.modelData.on; enabled: !row.modelData.locked
                       onClicked: root.act([row.modelData.name, row.modelData.on ? "off" : "on"]) }
            }
          }
          Item { width: 1; height: 8 }
          Label { text: "Languages you speak" }
          Item { width: 1; height: 6 }
          Rectangle {
            width: parent.width; height: 36; radius: 8; color: theme.soft; border.width: 1; border.color: langInput.activeFocus ? theme.accent : theme.line
            opacity: root.info.langsLocked ? 0.5 : 1
            TextInput {
              id: langInput
              readonly property string saved: root.info.langs.join(", ")
              onSavedChanged: text = saved
              anchors { left: parent.left; right: langSave.visible ? langSave.left : parent.right; margins: 12; verticalCenter: parent.verticalCenter }
              color: theme.fg; font.pixelSize: 14; clip: true; selectByMouse: true; selectionColor: theme.accent; selectedTextColor: theme.onAccent
              enabled: !root.info.langsLocked
              onAccepted: if (text !== saved) root.act(["langs", text])
              Keys.onTabPressed: root.tab = 0
              Keys.onBacktabPressed: root.tab = 1
              Keys.onEscapePressed: { if (text !== saved) text = saved; else root.hide() }
            }
            Btn { id: langSave; visible: langInput.text !== langInput.saved; text: "Save"; primary: true; anchors { right: parent.right; rightMargin: 4; verticalCenter: parent.verticalCenter } onClicked: root.act(["langs", langInput.text]) }
          }
          Label { topPadding: 6; bottomPadding: 10; width: parent.width; wrapMode: Text.Wrap; font.pixelSize: 12; color: theme.dim; text: "Codes like fa-IR, en-US or de-DE, separated by commas" }
        }
      }

      // Footer: messages, or how long things are kept.
      Item {
        id: footer
        anchors { left: parent.left; right: parent.right; bottom: parent.bottom; leftMargin: 16; rightMargin: 16; bottomMargin: 10 }
        height: 32
        Label {
          anchors { left: parent.left; right: clear.visible ? clear.left : parent.right; rightMargin: 8; verticalCenter: parent.verticalCenter }
          elide: Text.ElideRight; font.pixelSize: 12; color: root.flash && root.flashBad ? theme.bad : theme.dim
          text: root.flash ? root.flash
              : root.tab === 0 ? "Enter copies, Shift+Enter pastes. Kept for " + root.info.limits.days + " days"
              : root.tab === 1 ? "Used while listening and when cleaning up"
              : "gemini-dictate " + root.info.version
        }
        Btn {
          id: clear
          visible: root.tab === 0 && root.info.history.length > 0
          anchors { right: parent.right; verticalCenter: parent.verticalCenter }
          danger: root.confirmClear; text: root.confirmClear ? "Delete all?" : "Clear all"
          onClicked: { if (root.confirmClear) root.act(["history", "clear"]); root.confirmClear = !root.confirmClear }
        }
      }
    }
  }

  onTabChanged: { input.text = ""; confirmClear = false; if (tab < 2) input.forceActiveFocus(); else langInput.forceActiveFocus() }
  function addWord() { var w = input.text.trim(); if (!w) return; act(["words", "add", w], function(code) { if (code === 0) input.text = "" }) }
}

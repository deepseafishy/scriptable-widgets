// Seoul subway real-time arrivals (small widget): next trains at three stations
// API: realtimeStationArrival, Seoul Open Data Plaza (https://data.seoul.go.kr)

// key issued by the Seoul Open Data Plaza ("sample" only answers for 서울 with 5 rows)
const API_KEY = ""

// stations to show, spelled as the API expects (no trailing "역"); the 160x160 layout has room for three
const STATIONS = ["마곡나루", "등촌", "염창"]

// LINE:       badge text from LINES below, e.g. "9" (null = every line, mixed together)
// DIRECTIONS: one 40x40 cell each, left to right: "상행" | "하행" | "내선" | "외선" (line 2 uses 내선/외선)
const LINE = "9"
const DIRECTIONS = ["하행", "상행"]

// directions to leave empty at a station: their cell stays, with nothing in it (not even a dash)
const EMPTY_CELLS = { "마곡나루": ["하행"] }

// a small widget has a single tap target, the whole widget: tapping it runs this Shortcut
const REFRESH_SHORTCUT = "Refresh"

const TRAINS_PER_CELL = 2
const REFRESH_SECONDS = 60
const FETCH_ROWS = 40         // the API lists every line and direction at the station
const MAX_AGE = 600           // seconds; older records are not used to correct arrival times
const SECONDS_PER_STOP = 120  // the API often gives only "[N]번째 전역" (N stations away): N * this = estimate
const ENTERING_SECONDS = 15   // at or below this a train shows "진입" instead of its time

const API_URL = "http://swopenAPI.seoul.go.kr/api/subway"

// colors: an express (급행) train is red; a muted color means the time is an estimate
const COLOR_BG               = new Color("242424", 1)
const COLOR_TEXT             = new Color("FFFFFF", 1)
const COLOR_SUB              = new Color("808080", 1)
const COLOR_ESTIMATE         = new Color("A0A0A0", 1)
const COLOR_SOON             = new Color("FFD60A", 1)
const COLOR_EXPRESS          = new Color("FF453A", 1)
const COLOR_EXPRESS_ESTIMATE = new Color("C98580", 1)

// sizes, 160x160 in all: top band 20 (updated), label band 20 (하행 / 상행), three rows of 40
//   row  = left half 80x40 (line icon + station name) + right half 80x40 (one 40x40 cell per direction)
//   cell = TRAINS_PER_CELL lines, one train each (the time left)
const SIZE_GRID  = new Size(160, 160)
const SIZE_BAND  = new Size(160, 20)
const SIZE_ROW   = new Size(160, 40)
const SIZE_HALF  = new Size(80, 40)
const SIZE_CELL  = new Size(40, 40)
const SIZE_LINE  = new Size(40, SIZE_CELL.height / TRAINS_PER_CELL)
const SIZE_BADGE = new Size(18, 18)
const SIZE_NAME  = new Size(49, 40)

// one size for every station name: the longest name has to fit its slot (a Hangul syllable is about 1em wide)
const NAME_SIZE = Math.min(11, Math.floor(SIZE_NAME.width / Math.max(...STATIONS.map(name => name.length))))

// the times left use this size: five monospaced characters are 3 * size points wide, in a 40pt line (13 is the most)
const TIME_SIZE = 12

// the 하행 / 상행 labels and the 진입 / 도착 words share this size
const LABEL_SIZE = 10

// fonts
const FONT_UPDATED = Font.regularSystemFont(9)
const FONT_LABEL   = Font.regularSystemFont(LABEL_SIZE)
const FONT_BADGE   = Font.boldSystemFont(11)
const FONT_NAME    = Font.semiboldSystemFont(NAME_SIZE)
const FONT_TIME    = Font.semiboldMonospacedSystemFont(TIME_SIZE)
const FONT_STATE   = Font.semiboldSystemFont(LABEL_SIZE)
const FONT_MESSAGE = Font.mediumSystemFont(12)

const DF_TIME = new DateFormatter()
DF_TIME.dateFormat = "HH:mm"

// subwayId used by the API -> badge text and color
//   K Gyeongui-Jungang, A Airport Railroad, G Gyeongchun, SU Suin-Bundang, S Shinbundang, U Ui-Sinseol
const LINES = {
  "1001": { name: "1",  color: new Color("0052A4", 1) },
  "1002": { name: "2",  color: new Color("00A84D", 1) },
  "1003": { name: "3",  color: new Color("EF7C1C", 1) },
  "1004": { name: "4",  color: new Color("00A5DE", 1) },
  "1005": { name: "5",  color: new Color("996CAC", 1) },
  "1006": { name: "6",  color: new Color("CD7C2F", 1) },
  "1007": { name: "7",  color: new Color("747F00", 1) },
  "1008": { name: "8",  color: new Color("E6186C", 1) },
  "1009": { name: "9",  color: new Color("BDB092", 1) },
  "1063": { name: "K",  color: new Color("77C4A3", 1) },
  "1065": { name: "A",  color: new Color("0090D2", 1) },
  "1067": { name: "G",  color: new Color("0C8E72", 1) },
  "1075": { name: "SU", color: new Color("F5A200", 1) },
  "1077": { name: "S",  color: new Color("D4003B", 1) },
  "1092": { name: "U",  color: new Color("B0CE18", 1) },
}

// the badge shown left of each station name (none when LINE is null)
const BADGE = Object.values(LINES).find(line => line.name == LINE) || null

async function fetchArrivals(station)
{
  const url = API_URL + "/" + API_KEY + "/json/realtimeStationArrival/0/" + FETCH_ROWS + "/" + encodeURIComponent(station)
  const req = new Request(url)
  req.timeoutInterval = 10
  const result = await req.loadJSON()

  // failures come back as a bare { status, code, message } without the list
  if (!Array.isArray(result.realtimeArrivalList))
  {
    const error = result.errorMessage || result
    if (error.code == "INFO-200")  // no data
      return []
    throw new Error(error.code || "bad response")
  }

  return result.realtimeArrivalList
}

// seconds since the API generated this record (recptnDt, in KST); 0 if missing or implausible
function recordAge(item, now)
{
  const age = (now - new Date(String(item.recptnDt).replace(" ", "T") + "+09:00")) / 1000
  return age > 0 && age < MAX_AGE ? age : 0
}

// stations between the train and this one, from arvlCd or arvlMsg2 ("[3]번째 전역 (신림)")
function stopsAway(item)
{
  if (item.arvlCd == "3" || item.arvlCd == "4" || item.arvlCd == "5")
    return 1

  const match = /\[(\d+)\]번째 전역/.exec(item.arvlMsg2)
  return match ? parseInt(match[1]) : null
}

// what to show for the arrival: the seconds left, or a short text; order is a sort key in seconds
function describeArrival(item, now)
{
  // 0 entering, 1 arrived: the train is at the platform
  if (item.arvlCd == "0")
    return { text: "진입", order: 0 }
  if (item.arvlCd == "1")
    return { text: "도착", order: 0 }

  const age = recordAge(item, now)
  let seconds = parseInt(item.barvlDt)
  let estimate = false

  if (seconds > 0)
  {
    seconds -= age
  }
  else
  {
    const stops = stopsAway(item)
    if (stops == null)  // nothing usable: show the API's own message, sorted last
      return { text: String(item.arvlMsg2 || "").split(" (")[0] || "-", order: 99999 }

    seconds = stops * SECONDS_PER_STOP - age
    estimate = true
  }

  // about to enter the station: the word says more than a few seconds
  if (seconds <= ENTERING_SECONDS)
    return { text: "진입", order: 0 }

  return { seconds: seconds, estimate: estimate, order: seconds }
}

function toTrain(item, now)
{
  const arrival = describeArrival(item, now)

  return {
    direction: item.updnLine,
    express: item.btrainSttus == "급행",
    text: arrival.text,
    seconds: arrival.seconds,
    estimate: arrival.estimate,
    order: arrival.order,
  }
}

function pickTrains(items, now)
{
  return items
    .filter(item => item.arvlCd != "2")  // already left this station
    .filter(item => LINE == null || (LINES[item.subwayId] || {}).name == LINE)
    .map(item => toTrain(item, now))
    .sort((a, b) => a.order - b.order)
}

// one list of trains per direction, soonest first; a direction in EMPTY_CELLS gets none and is marked blank
async function loadStation(name, now)
{
  const blank = DIRECTIONS.map(direction => (EMPTY_CELLS[name] || []).includes(direction))

  try
  {
    const trains = pickTrains(await fetchArrivals(name), now)
    const cells = DIRECTIONS.map((direction, i) => blank[i] ? [] : trains.filter(train => train.direction == direction).slice(0, TRAINS_PER_CELL))
    return { name: name, cells: cells, blank: blank, error: null }
  }
  catch (error)
  {
    return { name: name, cells: DIRECTIONS.map(direction => []), blank: blank, error: String(error.message) }
  }
}

// seconds until the widget should be reloaded: when the soonest listed train arrives (its time is out of date
// then), at most REFRESH_SECONDS (iOS only treats this as a hint and usually reloads later)
function refreshDelay(stations)
{
  let delay = REFRESH_SECONDS
  for (const station of stations)
    for (const cell of station.cells)
      for (const train of cell)
        if (train.seconds != null)
          delay = Math.min(delay, train.seconds + 1)

  return Math.max(15, delay)
}

// white / gray for a local train (gray = estimate), red / muted red for an express
function timeColor(train)
{
  if (train.express)
    return train.estimate ? COLOR_EXPRESS_ESTIMATE : COLOR_EXPRESS

  return train.estimate ? COLOR_ESTIMATE : COLOR_TEXT
}

// the time left as "07:35": minutes and seconds, two digits each
function remaining(seconds)
{
  const total = Math.floor(seconds)
  return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0")
}

// how wide the text is in points, estimated: every character of a monospaced font is 0.6em, a Hangul syllable
// about 1em, anything else in the system font less (0.5em is rough; it only matters for centering)
function textWidth(text, size, monospaced)
{
  let em = 0
  for (const char of text)
    em += monospaced ? 0.6 : (/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]/.test(char) ? 1 : 0.5)

  return em * size
}

// adds text centered in a stack `width` wide, between two fixed spacers and not two flexible ones: a flexible
// spacer keeps about 8pt free on iOS, so a 40pt line left its text only 24pt (the time shrank, and a 12pt one
// ended in "..."). These spacers are as long as the centering needs, from the estimated width of the text.
function addCentered(stack, width, text, font, size, monospaced)
{
  const gap = (width - textWidth(text, size, monospaced)) / 2

  if (gap > 0)
    stack.addSpacer(gap)

  const text_centered = stack.addText(text)
  text_centered.font = font
  text_centered.lineLimit = 1
  text_centered.minimumScaleFactor = 0.5  // if the estimate is short, shrink the text instead of "..."

  if (gap > 0)
    stack.addSpacer(gap)

  return text_centered
}

// a 160x20 band: one line of small centered text, or empty
function addBand(stack, text)
{
  const stack_band = stack.addStack()
  stack_band.size = SIZE_BAND
  stack_band.centerAlignContent()

  if (text == null)
    return

  stack_band.addSpacer()

  const text_band = stack_band.addText(text)
  text_band.font = FONT_UPDATED
  text_band.textColor = COLOR_SUB

  stack_band.addSpacer()
}

// the label band: blank above the left half, then one 40x20 label over each direction's cell
function addLabels(stack)
{
  const stack_labels = stack.addStack()
  stack_labels.size = SIZE_BAND
  stack_labels.spacing = 0

  const stack_blank = stack_labels.addStack()
  stack_blank.size = new Size(SIZE_HALF.width, SIZE_BAND.height)

  for (const direction of DIRECTIONS)
  {
    const stack_label = stack_labels.addStack()
    stack_label.size = new Size(SIZE_CELL.width, SIZE_BAND.height)
    stack_label.centerAlignContent()

    const text_label = addCentered(stack_label, SIZE_CELL.width, direction, FONT_LABEL, LABEL_SIZE, false)
    text_label.textColor = COLOR_SUB
  }
}

// one train in its 40x20 line: the time left, or a short word, centered
function addTime(stack, train)
{
  const stack_line = stack.addStack()
  stack_line.size = SIZE_LINE
  stack_line.centerAlignContent()

  if (train == null)
    return

  // plain text, a snapshot taken now: it does not tick (a live timer got cut short to "...")
  if (train.seconds != null)
  {
    const text_time = addCentered(stack_line, SIZE_LINE.width, remaining(train.seconds), FONT_TIME, TIME_SIZE, true)
    text_time.textColor = timeColor(train)
  }
  else
  {
    const text_state = addCentered(stack_line, SIZE_LINE.width, train.text, FONT_STATE, LABEL_SIZE, false)
    text_state.textColor = train.express ? COLOR_EXPRESS : (train.order < 60 ? COLOR_SOON : COLOR_SUB)
  }
}

// one direction: TRAINS_PER_CELL lines, soonest first; a blank cell stays empty
function addCell(stack, trains, blank)
{
  const stack_cell = stack.addStack()
  stack_cell.size = SIZE_CELL
  stack_cell.layoutVertically()
  stack_cell.spacing = 0

  for (let i = 0; i < TRAINS_PER_CELL; i++)
  {
    // a dash when the direction has no train at all (but nothing in a blank cell)
    const none = i == 0 && !blank ? { text: "-", order: 99999 } : null
    addTime(stack_cell, trains[i] || none)
  }
}

function addStation(stack, station)
{
  const stack_row = stack.addStack()
  stack_row.size = SIZE_ROW
  stack_row.centerAlignContent()
  stack_row.spacing = 0

  // left half: line icon + station name
  const stack_left = stack_row.addStack()
  stack_left.size = SIZE_HALF
  stack_left.centerAlignContent()
  stack_left.spacing = 0
  stack_left.addSpacer(6)

  const stack_badge = stack_left.addStack()
  stack_badge.size = SIZE_BADGE
  if (BADGE != null)
  {
    stack_badge.cornerRadius = SIZE_BADGE.width / 2
    stack_badge.backgroundColor = BADGE.color
    stack_badge.centerAlignContent()

    const text_badge = stack_badge.addText(BADGE.name)
    text_badge.font = FONT_BADGE
    text_badge.textColor = COLOR_TEXT
    text_badge.lineLimit = 1
    text_badge.minimumScaleFactor = 0.6
  }
  stack_left.addSpacer(5)

  // no scaling here: every name keeps the same size
  const stack_name = stack_left.addStack()
  stack_name.size = SIZE_NAME
  stack_name.centerAlignContent()

  const text_name = stack_name.addText(station.name)
  text_name.font = FONT_NAME
  text_name.textColor = COLOR_TEXT
  text_name.lineLimit = 1
  stack_name.addSpacer()

  // right half: one cell per direction
  const stack_right = stack_row.addStack()
  stack_right.size = SIZE_HALF
  stack_right.spacing = 0

  station.cells.forEach((trains, i) => addCell(stack_right, trains, station.blank[i]))
}

// takes the place of the three rows
function addMessage(stack, message)
{
  const stack_message = stack.addStack()
  stack_message.size = new Size(SIZE_ROW.width, SIZE_ROW.height * STATIONS.length)
  stack_message.centerAlignContent()
  stack_message.addSpacer()

  const text_message = stack_message.addText(message)
  text_message.font = FONT_MESSAGE
  text_message.textColor = COLOR_SUB
  text_message.centerAlignText()

  stack_message.addSpacer()
}

async function buildSmallWidget()
{
  const widget = new ListWidget()
  widget.backgroundColor = COLOR_BG
  widget.setPadding(0, 0, 0, 0)
  widget.url = "shortcuts://run-shortcut?name=" + encodeURIComponent(REFRESH_SHORTCUT)

  const now = new Date()

  let stations = []
  let message = null
  if (API_KEY == "")
  {
    message = "Set API_KEY"
  }
  else
  {
    stations = await Promise.all(STATIONS.map(name => loadStation(name, now)))

    if (stations.every(station => station.error != null))
      message = "Can't load\n" + stations[0].error.slice(0, 30)
    else if (stations.every(station => station.cells.every(cell => cell.length == 0)))
      message = "No trains"
  }

  widget.refreshAfterDate = new Date(now.getTime() + refreshDelay(stations) * 1000)

  // the 160x160 grid, centered in whatever size the widget really is
  widget.addSpacer()
  const stack_center = widget.addStack()
  stack_center.addSpacer()

  const stack_grid = stack_center.addStack()
  stack_grid.size = SIZE_GRID
  stack_grid.layoutVertically()
  stack_grid.spacing = 0

  stack_center.addSpacer()
  widget.addSpacer()

  addBand(stack_grid, "updated " + DF_TIME.string(now))

  if (message != null)
  {
    addBand(stack_grid, null)
    addMessage(stack_grid, message)
  }
  else
  {
    addLabels(stack_grid)

    for (const station of stations)
      addStation(stack_grid, station)
  }

  return widget
}

const widget = await buildSmallWidget()
if (config.runsInWidget)
  Script.setWidget(widget)
else
  await widget.presentSmall()
Script.complete()

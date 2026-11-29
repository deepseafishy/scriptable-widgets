// Seoul subway real-time arrivals (small widget): next trains at several stations
// API: realtimeStationArrival, Seoul Open Data Plaza (https://data.seoul.go.kr)

// key issued by the Seoul Open Data Plaza ("sample" only answers for 서울 with 5 rows)
const API_KEY = ""

// stations to show, spelled as the API expects (no trailing "역")
const STATIONS = ["마곡나루", "등촌", "염창"]

// LINE:       badge text from LINES below, e.g. "9" (null = every line, mixed together)
// DIRECTIONS: one column each: "상행" | "하행" | "내선" | "외선" (line 2 uses 내선/외선)
const LINE = "9"
const DIRECTIONS = ["상행", "하행"]

// a small widget has a single tap target, the whole widget: tapping it runs this Shortcut
const REFRESH_SHORTCUT = "Refresh"

const TRAINS_PER_CELL = 2
const REFRESH_SECONDS = 60
const FETCH_ROWS = 40         // the API lists every line and direction at the station
const MAX_AGE = 600           // seconds; older records are not used to correct arrival times
const SECONDS_PER_STOP = 120  // the API often gives only "[N]번째 전역" (N stations away): N * this = estimate
const ENTERING_SECONDS = 15   // at or below this a countdown is shown as "진입" instead

const API_URL = "http://swopenAPI.seoul.go.kr/api/subway"

// colors
const COLOR_BG       = new Color("242424", 1)
const COLOR_TEXT     = new Color("FFFFFF", 1)
const COLOR_SUB      = new Color("808080", 1)
const COLOR_ESTIMATE = new Color("A0A0A0", 1)
const COLOR_SOON     = new Color("FFD60A", 1)
const COLOR_EXPRESS  = new Color("FF453A", 1)

// sizes: a row is [badge + name] then one cell per direction, each cell [tag] [time] per train
const ROW_HEIGHT  = 16
const SIZE_BADGE  = new Size(14, 14)
const SIZE_NAME   = new Size(42, ROW_HEIGHT)
const SIZE_LEFT   = new Size(58, ROW_HEIGHT * TRAINS_PER_CELL)
const SIZE_HEADER = new Size(45, 11)
const SIZE_CELL   = new Size(45, ROW_HEIGHT * TRAINS_PER_CELL)
const SIZE_TIME   = new Size(45, ROW_HEIGHT)
const SIZE_TAG    = new Size(10, ROW_HEIGHT)
const SIZE_TIMER  = new Size(32, ROW_HEIGHT)

// one size for every station name: the longest name has to fit its slot (a Hangul syllable is about 1em wide)
const NAME_SIZE = Math.min(10, Math.floor(SIZE_NAME.width / Math.max(...STATIONS.map(name => name.length))))

// fonts
const FONT_UPDATED = Font.regularSystemFont(9)
const FONT_HEADER  = Font.regularSystemFont(9)
const FONT_BADGE   = Font.boldSystemFont(9)
const FONT_NAME    = Font.semiboldSystemFont(NAME_SIZE)
const FONT_TAG     = Font.boldSystemFont(9)
const FONT_TIME    = Font.semiboldMonospacedSystemFont(10)
const FONT_STATE   = Font.semiboldSystemFont(10)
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

// what to show for the arrival: a date to count down to, or a short text; order is a sort key in seconds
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

  // a countdown would only count back up from zero, so show the state instead
  if (seconds <= ENTERING_SECONDS)
    return { text: "진입", order: 0 }

  // pad: the countdown starts below 10 minutes, so it will read 7:35 style until it ends
  return { date: new Date(now.getTime() + seconds * 1000), estimate: estimate, pad: seconds < 600, order: seconds }
}

function toTrain(item, now)
{
  const arrival = describeArrival(item, now)

  return {
    direction: item.updnLine,
    express: item.btrainSttus == "급행",
    text: arrival.text,
    date: arrival.date,
    estimate: arrival.estimate,
    pad: arrival.pad,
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

// one list of trains per direction, soonest first
async function loadStation(name, now)
{
  try
  {
    const trains = pickTrains(await fetchArrivals(name), now)
    const cells = DIRECTIONS.map(direction => trains.filter(train => train.direction == direction).slice(0, TRAINS_PER_CELL))
    return { name: name, cells: cells, error: null }
  }
  catch (error)
  {
    return { name: name, cells: DIRECTIONS.map(direction => []), error: String(error.message) }
  }
}

// seconds until the widget should be reloaded: when the soonest countdown ends, at most REFRESH_SECONDS
// (iOS only treats this as a hint and usually reloads later)
function refreshDelay(stations, now)
{
  let delay = REFRESH_SECONDS
  for (const station of stations)
    for (const cell of station.cells)
      for (const train of cell)
        if (train.date != null)
          delay = Math.min(delay, (train.date - now) / 1000 + 1)

  return Math.max(15, delay)
}

function addTop(stack, now)
{
  const stack_top = stack.addStack()
  stack_top.addSpacer()

  const text_updated = stack_top.addText("updated " + DF_TIME.string(now))
  text_updated.font = FONT_UPDATED
  text_updated.textColor = COLOR_SUB

  stack_top.addSpacer()
}

function addHeader(stack)
{
  const stack_row = stack.addStack()

  // blank above the badge and station name
  const stack_blank = stack_row.addStack()
  stack_blank.size = new Size(SIZE_LEFT.width, SIZE_HEADER.height)

  for (const direction of DIRECTIONS)
  {
    stack_row.addSpacer()

    const stack_label = stack_row.addStack()
    stack_label.size = SIZE_HEADER
    stack_label.addSpacer()

    const text_label = stack_label.addText(direction)
    text_label.font = FONT_HEADER
    text_label.textColor = COLOR_SUB
  }
}

function addTime(stack, train)
{
  const stack_time = stack.addStack()
  stack_time.size = SIZE_TIME
  stack_time.centerAlignContent()

  // the tag has a slot of its own, apart from the timer, so the timers line up with or without it
  const stack_tag = stack_time.addStack()
  stack_tag.size = SIZE_TAG
  stack_tag.centerAlignContent()
  stack_time.addSpacer(3)

  const stack_timer = stack_time.addStack()
  stack_timer.size = SIZE_TIMER
  stack_timer.centerAlignContent()
  stack_timer.spacing = 0  // the "0" must sit right against the timer

  if (train == null)
    return

  if (train.express)
  {
    const text_tag = stack_tag.addText("급")
    text_tag.font = FONT_TAG
    text_tag.textColor = COLOR_EXPRESS
  }

  if (train.date != null)
  {
    const color = train.estimate ? COLOR_ESTIMATE : COLOR_TEXT

    // iOS writes the timer as 7:35 and cannot pad it, so a "0" in front makes it 07:35
    if (train.pad)
    {
      const text_zero = stack_timer.addText("0")
      text_zero.font = FONT_TIME
      text_zero.textColor = color
    }

    // iOS keeps counting this down between refreshes (and up again once it passes)
    const date_timer = stack_timer.addDate(train.date)
    date_timer.applyTimerStyle()
    date_timer.font = FONT_TIME
    date_timer.textColor = color
    date_timer.leftAlignText()
    date_timer.lineLimit = 1
    date_timer.minimumScaleFactor = 0.7
    stack_timer.addSpacer()
  }
  else
  {
    stack_timer.addSpacer()

    const text_state = stack_timer.addText(train.text)
    text_state.font = FONT_STATE
    text_state.textColor = train.order < 60 ? COLOR_SOON : COLOR_SUB
    text_state.lineLimit = 1
    text_state.minimumScaleFactor = 0.7
  }
}

function addCell(stack, trains)
{
  const stack_cell = stack.addStack()
  stack_cell.size = SIZE_CELL
  stack_cell.layoutVertically()

  for (let i = 0; i < TRAINS_PER_CELL; i++)
  {
    // a dash when the direction has no train at all
    const none = i == 0 ? { text: "-", order: 99999 } : null
    addTime(stack_cell, trains[i] || none)
  }
}

function addStation(stack, station)
{
  const stack_row = stack.addStack()

  const stack_left = stack_row.addStack()
  stack_left.size = SIZE_LEFT
  stack_left.centerAlignContent()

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
  stack_left.addSpacer(2)

  // no scaling here: every name keeps the same size
  const stack_name = stack_left.addStack()
  stack_name.size = SIZE_NAME
  stack_name.centerAlignContent()

  const text_name = stack_name.addText(station.name)
  text_name.font = FONT_NAME
  text_name.textColor = COLOR_TEXT
  text_name.lineLimit = 1
  stack_name.addSpacer()

  for (const trains of station.cells)
  {
    stack_row.addSpacer()
    addCell(stack_row, trains)
  }
}

function addMessage(stack, message)
{
  stack.addSpacer()

  const stack_message = stack.addStack()
  stack_message.addSpacer()

  const text_message = stack_message.addText(message)
  text_message.font = FONT_MESSAGE
  text_message.textColor = COLOR_SUB
  text_message.centerAlignText()
  stack_message.addSpacer()

  stack.addSpacer()
}

async function buildSmallWidget()
{
  const widget = new ListWidget()
  widget.backgroundColor = COLOR_BG
  widget.setPadding(10, 4, 8, 4)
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

  widget.refreshAfterDate = new Date(now.getTime() + refreshDelay(stations, now) * 1000)

  addTop(widget, now)

  if (message != null)
  {
    addMessage(widget, message)
  }
  else
  {
    widget.addSpacer(2)
    addHeader(widget)

    for (const station of stations)
    {
      widget.addSpacer()
      addStation(widget, station)
    }
  }

  return widget
}

const widget = await buildSmallWidget()
if (config.runsInWidget)
  Script.setWidget(widget)
else
  await widget.presentSmall()
Script.complete()

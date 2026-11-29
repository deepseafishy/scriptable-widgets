// Seoul subway real-time arrivals (small widget): next trains at several stations
// API: realtimeStationArrival, Seoul Open Data Plaza (https://data.seoul.go.kr)

// key issued by the Seoul Open Data Plaza ("sample" only answers for 서울 with 5 rows)
const API_KEY = ""

// stations to show, spelled as the API expects (no trailing "역")
const STATIONS = ["마곡나루", "등촌", "염창"]

// LINE:       badge text from LINE_NAMES below, e.g. "9" (null = every line, mixed together)
// DIRECTIONS: one column each: "상행" | "하행" | "내선" | "외선" (line 2 uses 내선/외선)
const LINE = "9"
const DIRECTIONS = ["상행", "하행"]

const TRAINS_PER_CELL = 2
const REFRESH_SECONDS = 60
const FETCH_ROWS = 40         // the API lists every line and direction at the station
const MAX_AGE = 600           // seconds; older records are not used to correct arrival times
const SECONDS_PER_STOP = 120  // the API often gives only "[N]번째 전역" (N stations away): N * this = estimate

const API_URL = "http://swopenAPI.seoul.go.kr/api/subway"

// colors
const COLOR_BG       = new Color("242424", 1)
const COLOR_TEXT     = new Color("FFFFFF", 1)
const COLOR_SUB      = new Color("808080", 1)
const COLOR_ESTIMATE = new Color("A0A0A0", 1)
const COLOR_SOON     = new Color("FFD60A", 1)
const COLOR_EXPRESS  = new Color("FF453A", 1)

// fonts
const FONT_HEADER  = Font.regularSystemFont(9)
const FONT_NAME    = Font.semiboldSystemFont(10)
const FONT_TAG     = Font.boldSystemFont(8)
const FONT_TIME    = Font.semiboldMonospacedSystemFont(12)
const FONT_STATE   = Font.semiboldSystemFont(11)
const FONT_MESSAGE = Font.mediumSystemFont(12)
const FONT_UPDATED = Font.regularSystemFont(9)

// sizes: name column + one cell per direction, each cell stacks TRAINS_PER_CELL times
const ROW_HEIGHT  = 15
const SIZE_HEADER = new Size(49, 12)
const SIZE_NAME   = new Size(40, ROW_HEIGHT * TRAINS_PER_CELL)
const SIZE_CELL   = new Size(49, ROW_HEIGHT * TRAINS_PER_CELL)
const SIZE_TIME   = new Size(49, ROW_HEIGHT)
const SIZE_TIMER  = new Size(38, ROW_HEIGHT)

const DF_TIME = new DateFormatter()
DF_TIME.dateFormat = "HH:mm"

// subwayId used by the API -> line name
//   K Gyeongui-Jungang, A Airport Railroad, G Gyeongchun, SU Suin-Bundang, S Shinbundang, U Ui-Sinseol
const LINE_NAMES = {
  "1001": "1",  "1002": "2",  "1003": "3",  "1004": "4",  "1005": "5",
  "1006": "6",  "1007": "7",  "1008": "8",  "1009": "9",
  "1063": "K",  "1065": "A",  "1067": "G",  "1075": "SU", "1077": "S", "1092": "U",
}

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

  if (seconds <= 0)
    return { text: "곧 도착", order: 0 }

  return { date: new Date(now.getTime() + seconds * 1000), estimate: estimate, order: seconds }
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
    order: arrival.order,
  }
}

function pickTrains(items, now)
{
  return items
    .filter(item => item.arvlCd != "2")  // already left this station
    .filter(item => LINE == null || LINE_NAMES[item.subwayId] == LINE)
    .map(item => toTrain(item, now))
    .sort((a, b) => a.order - b.order)
}

async function loadStation(name, now)
{
  try
  {
    return { name: name, trains: pickTrains(await fetchArrivals(name), now), error: null }
  }
  catch (error)
  {
    return { name: name, trains: [], error: String(error.message) }
  }
}

function addHeader(stack)
{
  const stack_row = stack.addStack()

  // blank above the station names
  const stack_blank = stack_row.addStack()
  stack_blank.size = new Size(SIZE_NAME.width, SIZE_HEADER.height)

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
  stack_time.addSpacer()

  if (train == null)
    return

  if (train.express)
  {
    const text_tag = stack_time.addText("급")
    text_tag.font = FONT_TAG
    text_tag.textColor = COLOR_EXPRESS
    stack_time.addSpacer(1)
  }

  const stack_timer = stack_time.addStack()
  stack_timer.size = SIZE_TIMER
  stack_timer.centerAlignContent()
  stack_timer.addSpacer()

  if (train.date != null)
  {
    // iOS keeps counting this down between refreshes (and up again once it passes)
    const date_timer = stack_timer.addDate(train.date)
    date_timer.applyTimerStyle()
    date_timer.font = FONT_TIME
    date_timer.textColor = train.estimate ? COLOR_ESTIMATE : COLOR_TEXT
    date_timer.rightAlignText()
    date_timer.lineLimit = 1
    date_timer.minimumScaleFactor = 0.7
  }
  else
  {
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

  const stack_name = stack_row.addStack()
  stack_name.size = SIZE_NAME
  stack_name.centerAlignContent()

  const text_name = stack_name.addText(station.name)
  text_name.font = FONT_NAME
  text_name.textColor = COLOR_TEXT
  text_name.lineLimit = 1
  text_name.minimumScaleFactor = 0.8
  stack_name.addSpacer()

  for (const direction of DIRECTIONS)
  {
    stack_row.addSpacer()
    addCell(stack_row, station.trains.filter(train => train.direction == direction).slice(0, TRAINS_PER_CELL))
  }
}

function addMessage(stack, message)
{
  stack.addSpacer()

  const text_message = stack.addText(message)
  text_message.font = FONT_MESSAGE
  text_message.textColor = COLOR_SUB
}

async function buildSmallWidget()
{
  const widget = new ListWidget()
  widget.backgroundColor = COLOR_BG
  widget.setPadding(10, 10, 8, 10)
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_SECONDS * 1000)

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
    else if (stations.every(station => station.trains.length == 0))
      message = "No trains"
  }

  if (message != null)
  {
    addMessage(widget, message)
  }
  else
  {
    addHeader(widget)
    widget.addSpacer(4)

    stations.forEach((station, i) =>
    {
      if (i > 0)
        widget.addSpacer(6)
      addStation(widget, station)
    })
  }

  widget.addSpacer()

  const text_updated = widget.addText("updated " + DF_TIME.string(now))
  text_updated.font = FONT_UPDATED
  text_updated.textColor = COLOR_SUB

  return widget
}

const widget = await buildSmallWidget()
if (config.runsInWidget)
  Script.setWidget(widget)
else
  await widget.presentSmall()
Script.complete()

// Seoul subway real-time arrivals (small widget)
// API: realtimeStationArrival, Seoul Open Data Plaza (https://data.seoul.go.kr)

// key issued by the Seoul Open Data Plaza ("sample" only answers for 서울 with 5 rows)
const API_KEY = ""

// station to show, spelled as the API expects (no trailing "역")
const STATION = "노량진"

// optional filters, null = show everything
//   LINE:      badge text from LINES below, e.g. "9"
//   DIRECTION: "상행" | "하행" | "내선" | "외선" (line 2 uses 내선/외선)
const LINE = null
const DIRECTION = null

const MAX_ROWS = 4
const REFRESH_SECONDS = 60
const FETCH_ROWS = 40  // the API lists every line and direction at the station
const MAX_AGE = 600    // seconds; older records are not used to correct arrival times

const API_URL = "http://swopenAPI.seoul.go.kr/api/subway"

// colors
const COLOR_BG      = new Color("242424", 1)
const COLOR_TEXT    = new Color("FFFFFF", 1)
const COLOR_SUB     = new Color("808080", 1)
const COLOR_SOON    = new Color("FFD60A", 1)
const COLOR_EXPRESS = new Color("FF453A", 1)

// fonts
const FONT_STATION = Font.semiboldSystemFont(12)
const FONT_BADGE   = Font.boldSystemFont(11)
const FONT_TAG     = Font.boldSystemFont(10)
const FONT_DEST    = Font.mediumSystemFont(13)
const FONT_ARRIVAL = Font.boldSystemFont(14)
const FONT_MESSAGE = Font.mediumSystemFont(12)
const FONT_UPDATED = Font.regularSystemFont(9)

const SIZE_BADGE = new Size(18, 18)

const DF_TIME = new DateFormatter()
DF_TIME.dateFormat = "HH:mm"

// subwayId used by the API -> badge text and color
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
  "1063": { name: "K",  color: new Color("77C4A3", 1) },  // Gyeongui-Jungang
  "1065": { name: "A",  color: new Color("0090D2", 1) },  // Airport Railroad
  "1067": { name: "G",  color: new Color("0C8E72", 1) },  // Gyeongchun
  "1075": { name: "SU", color: new Color("F5A200", 1) },  // Suin-Bundang
  "1077": { name: "S",  color: new Color("D4003B", 1) },  // Shinbundang
  "1092": { name: "U",  color: new Color("B0CE18", 1) },  // Ui-Sinseol
}
const LINE_OTHER = { name: "?", color: COLOR_SUB }

async function fetchArrivals()
{
  const url = API_URL + "/" + API_KEY + "/json/realtimeStationArrival/0/" + FETCH_ROWS + "/" + encodeURIComponent(STATION)
  const req = new Request(url)
  req.timeoutInterval = 10
  const result = await req.loadJSON()

  // failures come back as a bare { status, code, message } without the list
  if (!Array.isArray(result.realtimeArrivalList))
  {
    const error = result.errorMessage || result
    throw new Error(error.code || "bad response")
  }

  return result.realtimeArrivalList
}

// seconds until arrival if the API knows it, corrected for the age of the record
function secondsToArrival(item, now)
{
  const seconds = parseInt(item.barvlDt)
  if (!(seconds > 0))
    return null

  // recptnDt is when the record was generated, in KST
  const age = (now - new Date(String(item.recptnDt).replace(" ", "T") + "+09:00")) / 1000
  return Math.max(0, seconds - (age > 0 && age < MAX_AGE ? age : 0))
}

// stations between the train and this one, from arvlCd or arvlMsg2 ("[3]번째 전역 (신림)")
function stopsAway(item)
{
  if (item.arvlCd == "3" || item.arvlCd == "4" || item.arvlCd == "5")
    return 1

  const match = /\[(\d+)\]번째 전역/.exec(item.arvlMsg2)
  return match ? parseInt(match[1]) : null
}

// text to show for the arrival, and a sort key in seconds
function describeArrival(item, now)
{
  const seconds = secondsToArrival(item, now)
  const stops = stopsAway(item)

  if (item.arvlCd == "0")
    return { text: "진입", order: 0 }
  if (item.arvlCd == "1")
    return { text: "도착", order: 0 }
  if (seconds != null)
    return { text: seconds < 60 ? "곧 도착" : Math.floor(seconds / 60) + "분", order: seconds }
  if (stops != null)
    return { text: stops + "역 전", order: stops * 120 }

  // nothing usable: show the API's own message, sorted last
  return { text: String(item.arvlMsg2 || "").split(" (")[0] || "-", order: 99999 }
}

function toTrain(item, now)
{
  const arrival = describeArrival(item, now)
  const kind = item.btrainSttus

  return {
    line: LINES[item.subwayId] || LINE_OTHER,
    direction: item.updnLine,
    dest: item.bstatnNm ? item.bstatnNm + "행" : "",
    tag: kind && kind != "일반" ? (kind == "급행" ? "급" : kind) : "",
    arrival: arrival.text,
    order: arrival.order,
  }
}

function pickTrains(items, now)
{
  return items
    .filter(item => item.arvlCd != "2")  // already left this station
    .map(item => toTrain(item, now))
    .filter(train => LINE == null || train.line.name == LINE)
    .filter(train => DIRECTION == null || train.direction == DIRECTION)
    .sort((a, b) => a.order - b.order)
    .slice(0, MAX_ROWS)
}

function addTrain(stack, train)
{
  const stack_row = stack.addStack()
  stack_row.centerAlignContent()

  const stack_badge = stack_row.addStack()
  stack_badge.size = SIZE_BADGE
  stack_badge.cornerRadius = SIZE_BADGE.width / 2
  stack_badge.backgroundColor = train.line.color
  stack_badge.centerAlignContent()

  const text_badge = stack_badge.addText(train.line.name)
  text_badge.font = FONT_BADGE
  text_badge.textColor = COLOR_TEXT
  text_badge.lineLimit = 1
  text_badge.minimumScaleFactor = 0.6

  stack_row.addSpacer(6)

  if (train.tag != "")
  {
    const text_tag = stack_row.addText(train.tag)
    text_tag.font = FONT_TAG
    text_tag.textColor = COLOR_EXPRESS
    stack_row.addSpacer(3)
  }

  const text_dest = stack_row.addText(train.dest)
  text_dest.font = FONT_DEST
  text_dest.textColor = COLOR_TEXT
  text_dest.lineLimit = 1
  text_dest.minimumScaleFactor = 0.7

  stack_row.addSpacer()

  const text_arrival = stack_row.addText(train.arrival)
  text_arrival.font = FONT_ARRIVAL
  text_arrival.textColor = train.order < 60 ? COLOR_SOON : COLOR_TEXT
  text_arrival.lineLimit = 1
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

  const text_station = widget.addText(STATION)
  text_station.font = FONT_STATION
  text_station.textColor = COLOR_SUB
  widget.addSpacer(6)

  let trains = []
  let message = null
  if (API_KEY == "")
  {
    message = "Set API_KEY"
  }
  else
  {
    try
    {
      trains = pickTrains(await fetchArrivals(), now)
      if (trains.length == 0)
        message = "No trains"
    }
    catch (error)
    {
      // INFO-200 is the API's "no data"
      message = error.message == "INFO-200" ? "No trains" : "Can't load\n" + String(error.message).slice(0, 30)
    }
  }

  if (message != null)
  {
    addMessage(widget, message)
  }
  else
  {
    trains.forEach((train, i) =>
    {
      if (i > 0)
        widget.addSpacer(5)
      addTrain(widget, train)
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

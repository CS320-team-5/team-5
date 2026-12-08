export function compareMessages(left, right) {
  const micros = timestamp =>
    Number(
      (timestamp.match(/\.(\d+)/)?.[1] ?? '')
        .padEnd(6, '0')
        .slice(3, 6)
    )
  return Date.parse(left.timestamp) - Date.parse(right.timestamp)
    || micros(left.timestamp) - micros(right.timestamp)
    || Number(left.messageid) - Number(right.messageid)
}

export const messageCursor = message => ({
  timestamp: message.timestamp,
  messageid: message.messageid,
})

export async function readMessageWindow(
  getPage,
  start = null,
  isCurrent = () => true,
) {
  let page = await getPage()
  const items = [...page.items]
  while (
    isCurrent() &&
    start &&
    page.next_cursor &&
    page.items.length &&
    compareMessages(page.items[0], start) > 0
  ) {
    page = await getPage(page.next_cursor)
    items.push(...page.items)
  }
  const visible = (
    start
      ? items.filter(message => compareMessages(message, start) >= 0)
      : items
  ).sort(compareMessages)
  const hasEarlier = Boolean(
    page.next_cursor ||
    (start && items.some(message => compareMessages(message, start) < 0))
  )
  return {
    items: visible,
    nextCursor: hasEarlier
      ? (visible.length ? messageCursor(visible[0]) : start)
      : null,
  }
}
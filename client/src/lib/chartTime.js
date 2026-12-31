// Times on the charts (12/31): hours in lowercase with no space ("7pm",
// "12am"), as the site writes them.
const HOUR_MS = 3600 * 1000;

// "Dec 30, 7 PM" -> "Dec 30, 7pm". (Newer browsers put a narrow space
// before AM/PM; \s covers it.)
export const lowerAmPm = (text) => text.replace(/\s?([AP])M\b/g, (_, a) => `${a.toLowerCase()}m`);

export const hourText = (date) => lowerAmPm(date.toLocaleString('en-US', { hour: 'numeric' }));

// The x axis's labels for a chart from `from` to `to` (Dates) that spans
// two days at most: each hour, with the date under the first and under
// each new day's ("12am" over "Dec 31"). Longer charts are labelled by day
// or month, with no hours: Plot's own labels (undefined).
export function hourTicks(from, to) {
  if (to - from > 48 * HOUR_MS) return undefined;
  let last = null;
  return (d, i) => {
    const before = i === 0 ? null : last;
    last = d;
    const newDay = !before || before.toDateString() !== d.toDateString();
    return newDay ? `${hourText(d)}\n${d.toLocaleString('en-US', { month: 'short', day: 'numeric' })}` : hourText(d);
  };
}

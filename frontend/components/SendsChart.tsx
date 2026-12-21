import { num, week } from "@/lib/sample";

export function SendsChart() {
  const max = Math.max(...week.map((d) => d.sent));
  return (
    <ul className="chart" aria-label="Emails sent per day">
      {week.map((d) => (
        <li key={d.day}>
          <span className="val">{num(d.sent)}</span>
          <span className="bar" style={{ height: `${(d.sent / max) * 140}px` }} />
          <span>{d.day}</span>
        </li>
      ))}
    </ul>
  );
}

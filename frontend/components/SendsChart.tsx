import { num } from "@/components/ui";

export function SendsChart({ days }: { days: { day: string; sent: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.sent));
  return (
    <ul className="chart" aria-label="Emails sent per day">
      {days.map((d, i) => (
        <li key={`${d.day}-${i}`}>
          <span className="val">{num(d.sent)}</span>
          <span className="bar" style={{ height: `${Math.max(2, (d.sent / max) * 140)}px` }} />
          <span>{d.day}</span>
        </li>
      ))}
    </ul>
  );
}

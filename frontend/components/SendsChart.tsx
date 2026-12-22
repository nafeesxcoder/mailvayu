import { num } from "@/components/ui";

export function SendsChart({ days }: { days: { day: string; sent: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.sent));
  const empty = days.every((day) => day.sent === 0);
  return (
    <div className="chart">
      {empty && <p>Nothing sent this week yet.</p>}
      <ul aria-label="Emails sent per day">
        {days.map((d, i) => (
          <li key={`${d.day}-${i}`}>
            <span className={empty ? "sr" : "val"}>{num(d.sent)}</span>
            <span className="column" style={{ height: `${(d.sent / max) * 70}%` }} />
            <span>{d.day}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

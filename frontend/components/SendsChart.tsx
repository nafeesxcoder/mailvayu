"use client";

import { useId, useRef, useState, type PointerEvent } from "react";
import Link from "next/link";
import type { SendDay } from "@mailvanta/backend/reports";
import { Icon } from "./Icon";

const metrics = [
  { key: "sent", label: "Emails sent", icon: "sent", empty: "No sends" },
  { key: "opened", label: "Opened", icon: "open", empty: "No opens yet" },
  { key: "clicked", label: "Clicked", icon: "pointer", empty: "No clicks yet" },
  { key: "replied", label: "Replies", icon: "reply", empty: "No replies yet" },
] as const;
type Metric = typeof metrics[number]["key"];

const number = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const rate = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

// Round the scale up to four readable steps, including small send volumes.
function scale(max: number) {
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(max / 4)));
  return Math.ceil(max / (4 * unit)) * unit;
}

function ActivityPlot({ days, metric }: { days: SendDay[]; metric: Metric }) {
  const gradient = useId();
  const [cursor, setCursor] = useState<number | null>(null);
  const peak = Math.max(...days.map((day) => day[metric]));
  const step = scale(Math.max(1, peak));
  const last = days.length - 1;
  const x = (i: number) => i * 100 / last;
  const y = (i: number) => 100 - days[i][metric] * 25 / step;
  const current = cursor ?? last;
  const { label, empty } = metrics.find((m) => m.key === metric)!;
  const line = days.map((_, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(i)}`).join(" ");
  const showDay = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setCursor(Math.max(0, Math.min(last, Math.round(last * (event.clientX - rect.left) / rect.width))));
  };

  return (
    <div className="activity-plot">
      <div className="activity-scale" aria-hidden="true">
        {[4, 3, 2, 1, 0].map((n) => <span key={n}>{compact.format(n * step)}</span>)}
      </div>
      <div
        className="activity-graph"
        role="slider"
        tabIndex={0}
        aria-label={`${label} by send date`}
        aria-valuemin={0} aria-valuemax={last} aria-valuenow={current}
        aria-valuetext={`${days[current].day}, ${label} ${number.format(days[current][metric])}`}
        onPointerDown={showDay}
        onPointerMove={showDay}
        onPointerLeave={(e) => { if (e.pointerType !== "touch") setCursor(null); }}
        onPointerCancel={() => setCursor(null)}
        onFocus={() => setCursor((i) => i ?? last)}
        onBlur={() => setCursor(null)}
        onKeyDown={(event) => {
          const next: Record<string, number> = { ArrowLeft: current - 1, ArrowDown: current - 1, ArrowRight: current + 1, ArrowUp: current + 1, Home: 0, End: last };
          if (event.key === "Escape") setCursor(null);
          if (event.key in next) {
            event.preventDefault();
            setCursor(Math.min(last, Math.max(0, next[event.key])));
          }
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity=".23" />
              <stop offset="100%" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((at) => <line key={at} x1="0" y1={at} x2="100" y2={at} stroke="#dee6f1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />)}
          <path d={`${line} V 100 H 0 Z`} fill={`url(#${gradient})`} />
          <path d={line} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {!peak && cursor === null && <span className="activity-zero">{empty}</span>}
        {days.map((day, i) => (
          <span key={day.day} className="activity-point" style={{ left: `${x(i)}%`, top: `${y(i)}%` }} data-current={current === i} hidden={last > 6 && i !== current} />
        ))}
        {cursor !== null && (
          <span className="activity-guide" style={{ left: `${x(cursor)}%` }}>
            <span className="activity-tooltip" data-side={cursor > last / 2 ? "left" : "right"}>
              {days[cursor].day} · {number.format(days[cursor][metric])}
            </span>
          </span>
        )}
      </div>
      <div className="activity-dates" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => {
          const i = Math.round(last * n / 6);
          return <span key={i} style={{ left: `${x(i)}%` }}>{days[i].day}</span>;
        })}
      </div>
    </div>
  );
}

type ActivityProps = {
  days: SendDay[];
  hasCampaigns: boolean;
  shortcut: { href: string; label: string; detail?: string };
};

export function SendsChart({ days, hasCampaigns, shortcut }: ActivityProps) {
  const [range, setRange] = useState(30);
  const monthButton = useRef<HTMLButtonElement>(null);
  const [metric, setMetric] = useState<Metric>("sent");
  const period = days.slice(-range);
  const total = (key: Exclude<keyof SendDay, "day">) => period.reduce((sum, day) => sum + day[key], 0);
  const sent = total("sent");
  const earlierSends = range === 7 && !sent && days.some((day) => day.sent > 0);

  return (
    <section className="panel activity" aria-label="Campaign activity">
      <div className="panel-heading">
        <h2>Campaign activity</h2>
        {hasCampaigns && <div className="activity-period" role="group" aria-label="Activity period">
          {[7, 30].map((length) => (
            <button key={length} type="button" ref={length === 30 ? monthButton : undefined}
              aria-label={`Last ${length} days`} aria-pressed={range === length}
              onClick={() => setRange(length)}>
              {length}<span> days</span>
            </button>
          ))}
        </div>}
      </div>
      <dl className="activity-metrics">
        {metrics.map(({ key, label, icon }) => {
          const value = total(key);
          // Opens and clicks only count among emails whose campaign tracked them; with none, they read Off, not 0%.
          const base = key === "opened" ? total("opensTracked") : key === "clicked" ? total("clicksTracked") : sent;
          const off = sent > 0 && !base;
          return (
            <div key={key} data-series={key} data-selected={sent > 0 && !off && metric === key}>
              <dt><Icon name={icon} size={16} />{label}</dt>
              <dd>{off ? "Off" : number.format(value)}
                {sent > 0 && !off && key !== "sent" && <small>{rate.format(value / base)}</small>}
                {!sent && <span className="activity-baseline" aria-hidden="true" />}
                {sent > 0 && !off && <button type="button" aria-label={`Show ${label.toLowerCase()} by send date`} aria-pressed={metric === key} onClick={() => setMetric(key)} />}
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="activity-body" data-series={metric}>
        {sent > 0 ? <ActivityPlot key={range + metric} days={period} metric={metric} /> : (
          <div className="activity-empty">
            <div>
              <h3>{hasCampaigns ? `No emails sent in the last ${range} days` : "Your first campaign starts here"}</h3>
              <p>{earlierSends ? "Switch to the 30-day view to see your earlier sends."
                : shortcut.detail ?? "Track opens, clicks and replies here once you send a campaign."}</p>
              {earlierSends ? (
                <button type="button" onClick={() => { setMetric("sent"); setRange(30); monthButton.current?.focus(); }}>
                  Show 30 days <Icon name="arrow" size={16} />
                </button>
              ) : (
                <Link href={shortcut.href}>{shortcut.label} <Icon name="arrow" size={16} /></Link>
              )}
            </div>
            <img src="/brand/campaign.webp" width={180} height={180} alt="" />
          </div>
        )}
      </div>
      {sent > 0 && <div className="activity-foot">
        <span>Bounced <b>{number.format(total("bounced"))}</b></span>
        <span>Unsubscribed <b>{number.format(total("unsubscribed"))}</b></span>
        {metric !== "sent" && <span>By send date</span>}
      </div>}
    </section>
  );
}

/**
 * Link Clicks card on the Responses page (ADR-080). Label + URL, total
 * clicks, and click-through vs submissions. Empty until someone taps a link.
 */

'use client';

import { useEffect, useState } from 'react';
import { clickThroughPct } from '../linkClickStats.js';
import { listFormLinkClicks, type LinkClickStat } from '../neon/linkClicksRemote.js';
import './linkClicks.css';

type Props = {
  formId: string;
  responses: number;
};

function displayUrl(url: string): string {
  return url.replace(/^mailto:/i, '').replace(/^tel:/i, '');
}

export function LinkClicks({ formId, responses }: Props) {
  const [rows, setRows] = useState<LinkClickStat[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    void listFormLinkClicks(formId).then((next) => {
      if (!cancelled) setRows(next);
    });
    return () => {
      cancelled = true;
    };
  }, [formId]);

  return (
    <section className="rsp-links" aria-labelledby="rsp-links-title">
      <header className="rsp-links-head">
        <h2 className="rsp-links-title" id="rsp-links-title">
          Link Clicks
        </h2>
        {rows && rows.length > 0 ? (
          <p className="rsp-links-meta">
            {rows.reduce((n, r) => n + r.clicks, 0)} total
            {responses > 0 ? ` · ${responses} response${responses === 1 ? '' : 's'}` : ''}
          </p>
        ) : null}
      </header>
      {rows === null ? (
        <p className="rsp-links-empty">Loading link clicks…</p>
      ) : rows.length === 0 ? (
        <p className="rsp-links-empty">
          No link clicks yet. When someone taps a link on the live form, it shows up here.
        </p>
      ) : (
        <ul className="rsp-links-list">
          {rows.map((row) => {
            const pct = clickThroughPct(row.clicks, responses);
            return (
              <li key={row.url} className="rsp-links-row">
                <div className="rsp-links-copy">
                  <span className="rsp-links-label">{row.label || displayUrl(row.url)}</span>
                  <span className="rsp-links-url" title={row.url}>
                    {row.url}
                  </span>
                </div>
                <div className="rsp-links-stats">
                  <span className="rsp-links-n">
                    {row.clicks} {row.clicks === 1 ? 'click' : 'clicks'}
                  </span>
                  <span className="rsp-links-pct">
                    {pct === null ? '—' : `${pct}%`}
                    <span className="rsp-sr"> of responses</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

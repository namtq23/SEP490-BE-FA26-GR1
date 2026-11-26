/**
 * UC-Q09 — HTML email báo giá theo mẫu specs/email-104/email-bao-gia-mau.html.
 * Bảng + style nội tuyến để hiển thị ổn trên Gmail / Outlook (không dùng <style>, flex, grid).
 */
import type { EmailModel } from './quotation-email.js';

const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const BRAND = '#0f5f66';
const BORDER = '#e3e8ee';
const box = `border:1px solid ${BORDER};border-radius:10px;border-collapse:separate;`;
const td = (style: string, html: string, extra = '') => `<td${extra} style="${style}">${html}</td>`;
const section = (html: string) => `<tr><td style="padding:8px 32px 0;">${html}</td></tr>`;
const h2 = (text: string, margin = '24px 0 10px') =>
  `<h2 style="margin:${margin};font-size:17px;color:#111827;">${esc(text)}</h2>`;
const table = (rows: string, style = '') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${style}">${rows}</table>`;

function summary(m: EmailModel): string {
  const rows = m.summary
    .map((r, i) => {
      const line = i ? `border-top:1px solid ${BORDER};` : '';
      const tone =
        r.tone === 'price'
          ? `font-size:18px;color:${BRAND};font-weight:700;`
          : r.tone === 'warn'
            ? 'font-size:14px;color:#b45309;font-weight:600;'
            : 'font-size:14px;color:#111827;font-weight:600;';
      return `<tr>${td(`padding:10px 16px;font-size:14px;color:#6b7280;width:36%;${line}`, esc(r.label))}${td(
        `padding:10px 16px;${tone}${line}`,
        esc(r.value),
      )}</tr>`;
    })
    .join('');
  return section(h2(m.summaryTitle, '16px 0 10px') + table(rows, `${box}background:#f8fafc;`));
}

function tiers(m: EmailModel): string {
  const t = m.tiers;
  if (!t) return '';
  const cellStyle = (i: number, current: boolean, top = true) =>
    `padding:9px 16px;font-size:14px;${top ? `border-top:1px solid ${BORDER};` : ''}${
      current ? `font-weight:700;color:${BRAND};` : i >= 2 ? 'font-weight:600;' : ''
    }`;
  const head = `<tr style="background:#eef3f7;">${t.head
    .map((h, i) =>
      td(
        'padding:9px 16px;font-size:13px;color:#4b5563;font-weight:600;',
        esc(h),
        i >= 2 ? ' align="right"' : '',
      ),
    )
    .join('')}</tr>`;
  const rows = t.rows
    .map(
      (r) =>
        `<tr${r.current ? ' style="background:#f1f8f8;"' : ''}>${r.cells
          .map((c, i) => td(cellStyle(i, r.current), esc(c), i >= 2 ? ' align="right"' : ''))
          .join('')}</tr>`,
    )
    .join('');
  const single = t.singleRoom
    ? `<tr>${td(`padding:9px 16px;font-size:14px;border-top:1px solid ${BORDER};color:#4b5563;`, esc(t.singleRoom.label), ` colspan="${t.head.length - 1}"`)}${td(
        `padding:9px 16px;font-size:14px;font-weight:600;border-top:1px solid ${BORDER};`,
        esc(t.singleRoom.value),
        ' align="right"',
      )}</tr>`
    : '';
  return section(
    h2(t.title, '24px 0 4px') +
      `<p style="margin:0 0 10px;font-size:13px;color:#6b7280;">${esc(t.note)}</p>` +
      table(head + rows + single, `${box}overflow:hidden;`),
  );
}

function days(m: EmailModel): string {
  if (!m.days.length) return '';
  const cards = m.days
    .map((d) => {
      const header =
        `<span style="display:inline-block;background:${BRAND};color:#ffffff;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;">${esc(d.badge)}</span>` +
        (d.date ? `<span style="font-size:13px;color:#4b5563;margin-left:8px;">${esc(d.date)}</span>` : '') +
        (d.title
          ? `<div style="font-size:16px;font-weight:700;color:#111827;margin-top:6px;">${esc(d.title)}</div>`
          : '');
      const services = d.groups.length
        ? table(
            d.groups
              .map(
                (g) =>
                  `<tr>${td('padding:3px 0;color:#6b7280;width:110px;vertical-align:top;', esc(g.label))}${td(
                    'padding:3px 0;color:#111827;',
                    g.lines.map(esc).join('<br />'),
                  )}</tr>`,
              )
              .join(''),
            'font-size:13px;',
          )
        : '';
      const body =
        (d.description
          ? `<p style="margin:0 0 ${services ? '10px' : '0'};white-space:pre-wrap;">${esc(d.description)}</p>`
          : '') + services;
      return table(
        `<tr>${td(`background:#f1f8f8;padding:12px 16px;border-radius:10px 10px 0 0;`, header)}</tr>` +
          (body
            ? `<tr>${td('padding:12px 16px;font-size:14px;line-height:1.6;color:#374151;', body)}</tr>`
            : ''),
        `${box}margin-bottom:12px;`,
      );
    })
    .join('');
  return section(h2(m.itineraryTitle) + cards);
}

function includes(m: EmailModel): string {
  if (!m.inclusions && !m.exclusions) return '';
  const card = (b: { title: string; lines: string[] }, color: string, border: string, bg: string) =>
    table(
      `<tr>${td(`padding:12px 16px 4px;font-size:14px;font-weight:700;color:${color};`, esc(b.title))}</tr>` +
        `<tr>${td('padding:0 16px 12px;font-size:13px;line-height:1.7;color:#374151;', b.lines.map((l) => `• ${esc(l)}`).join('<br />'))}</tr>`,
      `border:1px solid ${border};border-radius:10px;border-collapse:separate;background:${bg};`,
    );
  const inc = m.inclusions ? card(m.inclusions, BRAND, '#cfe7e7', '#f4fbfb') : '';
  const exc = m.exclusions ? card(m.exclusions, '#b45309', '#f1dcc4', '#fdf8f2') : '';
  const both = inc && exc;
  const row = both
    ? `<tr>${td('vertical-align:top;padding-right:8px;', inc, ' width="50%"')}${td('vertical-align:top;padding-left:8px;', exc, ' width="50%"')}</tr>`
    : `<tr>${td('vertical-align:top;', inc || exc)}</tr>`;
  return section(table(row, 'margin-top:24px;'));
}

function terms(m: EmailModel): string {
  if (!m.terms) return '';
  return section(
    h2(m.terms.title, '24px 0 8px') +
      `<ul style="margin:0;padding-left:20px;font-size:13px;line-height:1.75;color:#374151;">${m.terms.lines
        .map((l) => `<li>${esc(l)}</li>`)
        .join('')}</ul>`,
  );
}

export function renderEmailHtml(m: EmailModel): string {
  const message = m.message
    ? table(
        `<tr>${td(`border-left:3px solid ${BRAND};background:#f1f8f8;padding:12px 16px;font-size:14px;color:#1f2937;white-space:pre-wrap;`, esc(m.message))}</tr>`,
        'margin:4px 0 8px;',
      )
    : '';
  const button = m.ctaButton
    ? table(
        `<tr>${td(`background:${BRAND};border-radius:8px;`, `<a href="${esc(m.ctaButton.href)}" style="display:inline-block;padding:11px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${esc(m.ctaButton.label)}</a>`)}</tr>`,
        'width:auto;margin:0 0 20px;',
      )
    : '';
  const [signer, ...rest] = m.signature;
  return `<!doctype html>
<html lang="${m.lang}">
  <head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${esc(m.subject)}</title></head>
  <body style="margin:0;padding:0;background:#eef2f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(m.preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6;padding:32px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dde3ea;">
          <tr><td style="background:${BRAND};padding:22px 32px;">${table(
            `<tr>${td('font-size:20px;font-weight:700;color:#ffffff;letter-spacing:0.3px;', 'BBK Travel')}${td(
              'font-size:13px;color:#cfeeee;',
              esc(`${m.heading} · ${m.codeLine}`),
              ' align="right"',
            )}</tr>`,
          )}</td></tr>
          <tr><td style="padding:28px 32px 8px;font-size:15px;line-height:1.65;color:#374151;">
            <p style="margin:0 0 12px;">${esc(m.greeting)}</p>
            <p style="margin:0 0 12px;">${esc(m.intro)}</p>
            ${message}
          </td></tr>
          ${summary(m)}
          ${tiers(m)}
          ${days(m)}
          ${includes(m)}
          ${terms(m)}
          <tr><td style="padding:24px 32px 28px;font-size:15px;line-height:1.65;color:#374151;">
            <p style="margin:0 0 16px;">${esc(m.cta)}</p>
            ${button}
            <p style="margin:0;">${esc(m.regards)}</p>
            <p style="margin:4px 0 0;">${signer ? `<strong>${esc(signer)}</strong>` : ''}${rest.length ? `<br />${rest.map(esc).join('<br />')}` : ''}</p>
          </td></tr>
          <tr><td style="padding:16px 32px;background:#f8fafc;border-top:1px solid ${BORDER};color:#9ca3af;font-size:12px;line-height:1.6;">${esc(m.footer)}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

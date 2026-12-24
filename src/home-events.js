// How the records of a household read, on the family's own pages and in the team's list.
import { stepText } from './card-scan.js';
import { BIOSCAN_KIT } from './kits.js';
import { displayDate } from './data.js';
import { icon } from './icons.js';
import { esc } from './ui.js';

export const amounts = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 3 });
export const levels = { low: 'Бага', medium: 'Дунд', high: 'Өндөр', unread: 'Тодорхойгүй' };
export const smells = { low: 'Бага', medium: 'Мэдэгдэхүйц', strong: 'Хүчтэй' };
export const fills = { low: 'Бага', medium: 'Дунд', high: 'Их' };
export const eventNames = { condition: 'Ажиглалт', test: 'Хөрсний тест', use: 'Бэлдмэл хэрэглэсэн', stock: 'Нөөц нэмсэн', emptying: 'Соруулсан', plan: 'Хуваарь тохируулсан' };
const eventIcons = { condition: 'leaf', test: 'scan', use: 'check', stock: 'layers', emptying: 'droplet', plan: 'calendar' };

export function dateOf(input) {
  if (!input) return '';
  return displayDate(input);
}
export const quantity = (number, unit) => `${amounts.format(number)} ${esc(unit)}`;

export function testText(event) {
  if (event.readings) return `Ханд · фосфат ${amounts.format(event.readings.phosphate)} mg/L · нитрат ${amounts.format(event.readings.nitrate)} mg/L · pH ${amounts.format(event.readings.ph)}`;
  if (event.scan) return 'BioScan · ' + event.scan.results.map(row => `${BIOSCAN_KIT.analytes.find(item => item.key === row.key).short} ${stepText(row)}`).join(' · ');
  return `Тестийн дүн · ${levels[event.status]}`;
}

export function describeEvent(event) {
  switch (event.type) {
    case 'test': return testText(event);
    case 'condition': return `Үнэр ${smells[event.smell].toLowerCase()} · Дүүрэлт ${fills[event.fill].toLowerCase()}`;
    case 'use': return `${esc(event.product)} · ${quantity(event.dose,event.unit)}`;
    case 'stock': return `${esc(event.product)} · ${quantity(event.amount,event.unit)}${event.supplier ? ' · '+esc(event.supplier) : ''}`;
    case 'plan': return `${esc(event.product)} · ${event.intervalDays} хоног тутам`;
    case 'emptying': return 'Бүртгэсэн соруулалтын өдөр';
    default: return '';
  }
}

/** `touch` lets the family open a record to correct or delete it. The team only reads. */
export function rows(events, touch = false) {
  return `<ul class="hh-events">${events.map(event => `<li><span class="hh-event-icon">${icon(eventIcons[event.type] || 'clipboard',18)}</span>
    <div><strong>${eventNames[event.type] || 'Бүртгэл'}</strong><span>${describeEvent(event)}</span></div>
    <time datetime="${esc(event.date)}">${dateOf(event.date)}</time>${touch ? `<button type="button" class="hh-event-open" data-event="${esc(event.id)}" aria-label="${eventNames[event.type] || 'Бүртгэл'} · ${dateOf(event.date)} · засах, устгах">${icon('chevron',15)}</button>` : ''}</li>`).join('')}</ul>`;
}

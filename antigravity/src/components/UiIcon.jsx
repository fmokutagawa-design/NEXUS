import React from 'react';
import './UiIcon.css';

// The names follow the sprite sheet in row order. Each row has eight tiles.
const glyphs = [
  'book', 'folder', 'folder-open', 'file', 'link', 'chart', 'robot', 'lock',
  'trophy', 'clipboard', 'upload', 'toolbox', 'search', 'camera', 'settings', 'library',
  'puzzle', 'close', 'cloud', 'check', 'dot', 'calendar', 'window', 'save',
  'copy', 'print', 'refresh', 'pen', 'move', 'archive', 'trash', 'pin',
  'unpin', 'cut', 'sparkles', 'tag', 'arrow-left', 'arrow-right', 'chevron-left', 'chevron-right',
  'chevron-down', 'menu', 'sun', 'moon', 'flower', 'warning', 'compass', 'palette',
  'clock', 'flag', 'bolt', 'person', 'box', 'info', 'plus', 'list',
  'globe', 'chart-line', 'star', 'chat', 'code', 'download', 'split', 'eye',
];
const positions = new Map(glyphs.map((name, index) => [
  name, `${(index % 8) * 100 / 7}% ${Math.floor(index / 8) * 100 / 7}%`,
]));

export default function UiIcon({ name }) {
  const position = positions.get(name);
  if (!position) return null;
  return <span aria-hidden="true" className="ui-icon" data-ui-icon={name} style={{ maskPosition: position }} />;
}

// Existing card files keep their original icon values on disk.
const cardGlyphs = {
  '📝': 'pen', '👤': 'person', '🗺': 'compass', '🔑': 'lock', '💡': 'sparkles',
  '📄': 'file', '🚩': 'flag', '🕒': 'clock', '🌍': 'globe', '📦': 'box',
  '⚔': 'bolt', '💬': 'chat', '🚚': 'move', '❤': 'flower', '🕵': 'search',
  '💪': 'flag', '☕': 'clock',
};

export function StoryCardIcon({ value }) {
  const glyph = String(value || '').replace(/\uFE0F/g, '');
  const icon = Object.hasOwn(cardGlyphs, glyph) ? cardGlyphs[glyph] : null;
  if (icon || !value) return <UiIcon name={icon || 'pen'} />;
  return value;
}

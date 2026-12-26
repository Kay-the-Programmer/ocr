export interface TextHistoryState {
  past: string[];
  present: string;
  future: string[];
}

const MAX_HISTORY = 60;

export class TextEditingService {
  static createHistory(initial: string): TextHistoryState {
    return { past: [], present: initial, future: [] };
  }

  static push(history: TextHistoryState, next: string): TextHistoryState {
    if (next === history.present) return history;
    const past = [...history.past, history.present].slice(-MAX_HISTORY);
    return { past, present: next, future: [] };
  }

  static undo(history: TextHistoryState): TextHistoryState {
    if (history.past.length === 0) return history;
    const previous = history.past[history.past.length - 1];
    const past = history.past.slice(0, -1);
    return {
      past,
      present: previous,
      future: [history.present, ...history.future].slice(0, MAX_HISTORY),
    };
  }

  static redo(history: TextHistoryState): TextHistoryState {
    if (history.future.length === 0) return history;
    const next = history.future[0];
    const future = history.future.slice(1);
    return {
      past: [...history.past, history.present].slice(-MAX_HISTORY),
      present: next,
      future,
    };
  }

  static escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  static countMatches(
    text: string,
    query: string,
    caseSensitive = false
  ): number {
    if (!query) return 0;
    const flags = caseSensitive ? 'g' : 'gi';
    const regex = new RegExp(this.escapeRegex(query), flags);
    return (text.match(regex) ?? []).length;
  }

  static replaceAll(
    text: string,
    query: string,
    replacement: string,
    caseSensitive = false
  ): { text: string; count: number } {
    if (!query) return { text, count: 0 };
    const flags = caseSensitive ? 'g' : 'gi';
    const regex = new RegExp(this.escapeRegex(query), flags);
    const matches = text.match(regex);
    if (!matches || matches.length === 0) return { text, count: 0 };
    return {
      text: text.replace(regex, replacement),
      count: matches.length,
    };
  }

  static replaceFirst(
    text: string,
    query: string,
    replacement: string,
    caseSensitive = false
  ): { text: string; replaced: boolean } {
    if (!query) return { text, replaced: false };
    const flags = caseSensitive ? '' : 'i';
    const regex = new RegExp(this.escapeRegex(query), flags);
    if (!regex.test(text)) return { text, replaced: false };
    return {
      text: text.replace(regex, replacement),
      replaced: true,
    };
  }

  static getStats(text: string): {
    characters: number;
    words: number;
    lines: number;
  } {
    const trimmed = text.trim();
    return {
      characters: text.length,
      words: trimmed ? trimmed.split(/\s+/).length : 0,
      lines: text ? text.split('\n').length : 0,
    };
  }
}

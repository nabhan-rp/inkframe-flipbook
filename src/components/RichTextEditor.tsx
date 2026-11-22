import React, { useEffect, useMemo, useRef } from 'react';
import {
  Bold,
  Code,
  Eraser,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Underline,
} from 'lucide-react';
import { sanitizeSafeHtml } from '../lib/sanitizeHtml';

interface RichTextEditorProps {
  value: string;
  onChange: (safeHtml: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  theme?: 'light' | 'dark';
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Tulis teks atau catatan di sini...',
  minHeightClass = 'min-h-[140px]',
  theme = 'light',
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedRef = useRef<string>('');

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const sanitized = sanitizeSafeHtml(value || '');
    if (sanitized !== lastEmittedRef.current && el.innerHTML !== sanitized) {
      el.innerHTML = sanitized;
      lastEmittedRef.current = sanitized;
    }
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const cleaned = sanitizeSafeHtml(el.innerHTML);
    lastEmittedRef.current = cleaned;
    onChange(cleaned);
  };

  const exec = (cmd: string, arg?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(cmd, false, arg);
    } catch {
      // Fallback ignored on unsupported browsers
    }
    emitChange();
  };

  const wrapCode = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    const text = sel?.toString()?.trim() || 'kode';
    try {
      document.execCommand('insertHTML', false, `<code>${text.replace(/</g, '&lt;')}</code>`);
    } catch {
      // ignore
    }
    emitChange();
  };

  const isDark = theme === 'dark';
  const toolbarBtn = `inline-flex items-center justify-center w-8 h-8 rounded-md text-xs font-medium transition-colors cursor-pointer ${
    isDark
      ? 'text-[#D1D5DB] hover:bg-[#31343D] hover:text-white'
      : 'text-[#374151] hover:bg-[#E5E0D5] hover:text-[#141619]'
  }`;

  return (
    <div
      className={`rounded-xl border overflow-hidden ${
        isDark ? 'bg-[#1D1F24] border-[#31343D]' : 'bg-[#FAF8F4] border-[#DCD6C8]'
      }`}
    >
      <div
        className={`flex flex-wrap items-center gap-1 px-2 py-1.5 border-b ${
          isDark ? 'bg-[#262930] border-[#31343D]' : 'bg-[#F2EFE9] border-[#DCD6C8]'
        }`}
      >
        <button type="button" onClick={() => exec('bold')} className={toolbarBtn} title="Tebal (Bold)">
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => exec('italic')} className={toolbarBtn} title="Miring (Italic)">
          <Italic className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => exec('underline')} className={toolbarBtn} title="Garis Bawah">
          <Underline className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('formatBlock', 'H3')}
          className={toolbarBtn}
          title="Subjudul (H3)"
        >
          <Heading3 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('insertUnorderedList')}
          className={toolbarBtn}
          title="Daftar Poin"
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('insertOrderedList')}
          className={toolbarBtn}
          title="Daftar Bernomor"
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={wrapCode} className={toolbarBtn} title="Format Kode / Rumus">
          <Code className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec('removeFormat')}
          className={toolbarBtn}
          title="Bersihkan Format"
        >
          <Eraser className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="relative">
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={emitChange}
          onBlur={emitChange}
          data-placeholder={placeholder}
          className={`w-full px-3.5 py-2.5 text-sm outline-none leading-relaxed ${minHeightClass} ${
            isDark ? 'text-[#FAF8F4]' : 'text-[#141619]'
          }`}
        />
        {!value && (
          <div
            className={`pointer-events-none absolute top-2.5 left-3.5 text-xs ${
              isDark ? 'text-[#6B7280]' : 'text-[#9CA3AF]'
            }`}
          >
            {placeholder}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Renders sanitized HTML cleanly as a React element tree via DOMParser (zero dangerouslySetInnerHTML).
 */
export function SafeHtmlView({ html, className = '' }: { html: string; className?: string }) {
  const safeMarkup = useMemo(() => sanitizeSafeHtml(html || ''), [html]);

  const nodes = useMemo(() => {
    if (typeof window === 'undefined' || !safeMarkup) return safeMarkup;
    const doc = new DOMParser().parseFromString(safeMarkup, 'text/html');

    const convertNode = (node: ChildNode, key: string): React.ReactNode => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return null;
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      const children = Array.from(el.childNodes).map((c, idx) => convertNode(c, `${key}-${idx}`));

      switch (tag) {
        case 'br':
          return <br key={key} />;
        case 'b':
        case 'strong':
          return (
            <strong key={key} className="font-bold">
              {children}
            </strong>
          );
        case 'i':
        case 'em':
          return (
            <em key={key} className="italic">
              {children}
            </em>
          );
        case 'u':
          return (
            <u key={key} className="underline">
              {children}
            </u>
          );
        case 's':
        case 'strike':
          return (
            <s key={key} className="line-through">
              {children}
            </s>
          );
        case 'h1':
        case 'h2':
        case 'h3':
        case 'h4':
          return (
            <h3 key={key} className="font-serif text-lg font-bold mt-4 mb-2">
              {children}
            </h3>
          );
        case 'p':
        case 'div':
          return (
            <p key={key} className="mb-2.5 leading-relaxed">
              {children}
            </p>
          );
        case 'ul':
          return (
            <ul key={key} className="list-disc pl-5 mb-3 space-y-1">
              {children}
            </ul>
          );
        case 'ol':
          return (
            <ol key={key} className="list-decimal pl-5 mb-3 space-y-1">
              {children}
            </ol>
          );
        case 'li':
          return <li key={key}>{children}</li>;
        case 'blockquote':
          return (
            <blockquote key={key} className="border-l-4 border-[#D9482B] pl-3 italic opacity-90 my-2.5">
              {children}
            </blockquote>
          );
        case 'code':
          return (
            <code
              key={key}
              className="px-1.5 py-0.5 rounded bg-black/10 font-mono text-[12px]"
            >
              {children}
            </code>
          );
        case 'pre':
          return (
            <pre key={key} className="p-3 rounded-lg bg-[#141619] text-[#FAF8F4] font-mono text-xs overflow-x-auto my-2.5">
              {children}
            </pre>
          );
        case 'a': {
          const href = el.getAttribute('href') || '';
          if (!/^https?:\/\//i.test(href)) {
            return <span key={key}>{children}</span>;
          }
          return (
            <a
              key={key}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#D9482B] underline hover:opacity-80"
            >
              {children}
            </a>
          );
        }
        default:
          return <span key={key}>{children}</span>;
      }
    };

    return Array.from(doc.body.childNodes).map((c, idx) => convertNode(c, `root-${idx}`));
  }, [safeMarkup]);

  return <div className={`text-sm leading-relaxed ${className}`}>{nodes}</div>;
}

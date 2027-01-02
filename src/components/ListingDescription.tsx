import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

/**
 * A listing description (Markdown from the dashboard's block editor) on the public site. Raw HTML is never
 * rendered, only the elements the editor can produce are allowed, and links must be http(s) or mailto and open
 * in a new tab. Headings step down to h3–h5 so they sit under the card or dialog title. A single line break is
 * kept (older descriptions are plain text with one item per line). Every element sets its own size because the
 * public site's base styles make a bare <p> or <a> 24px.
 */
const ALLOWED = [
  'p',
  'br',
  'strong',
  'em',
  'del',
  'code',
  'pre',
  'a',
  'ul',
  'ol',
  'li',
  'blockquote',
  'h3',
  'h4',
  'h5',
  'hr',
];

function safeHref(url: string) {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:', 'mailto:'].includes(parsed.protocol) ? parsed.href : '';
  } catch {
    return '';
  }
}

const sizes = {
  base: 'text-[15px] leading-7 text-foreground/85',
  sm: 'text-sm leading-6 text-muted-foreground',
};

const componentsFor = (text: string): Components => ({
  p: ({ children }) => <p className={text}>{children}</p>,
  h1: ({ children }) => <h3 className="mt-2 text-lg leading-7 font-semibold text-foreground">{children}</h3>,
  h2: ({ children }) => <h4 className="mt-2 text-base leading-7 font-semibold text-foreground">{children}</h4>,
  h3: ({ children }) => <h5 className="mt-1 text-[15px] leading-6 font-semibold text-foreground">{children}</h5>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  a: ({ href, children }) =>
    href ? (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[length:inherit] font-medium break-words text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
      >
        {children}
      </a>
    ) : (
      <>{children}</>
    ),
  ul: ({ children }) => <ul className={`${text} list-disc space-y-1 pl-5 marker:text-foreground/40`}>{children}</ul>,
  ol: ({ children }) => <ol className={`${text} list-decimal space-y-1 pl-5 marker:text-foreground/50`}>{children}</ol>,
  li: ({ children }) => <li className="pl-1 [&>p]:inline">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-primary/30 pl-4 text-foreground/75 [&_p]:text-foreground/75">
      {children}
    </blockquote>
  ),
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{children}</code>,
  pre: ({ children }) => (
    <pre className="overflow-x-auto rounded-md bg-muted p-3 text-[13px] leading-5 [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
  hr: () => <hr className="my-1 w-full border-0 border-t border-border bg-transparent" />,
});

const components = { base: componentsFor(sizes.base), sm: componentsFor(sizes.sm) };

export default function ListingDescription({
  markdown,
  size = 'base',
  className,
}: {
  markdown: string;
  /** `sm` for cards, `base` for a dialog or page */
  size?: 'base' | 'sm';
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-3 break-words', className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        allowedElements={[...ALLOWED, 'h1', 'h2']}
        unwrapDisallowed
        skipHtml
        urlTransform={safeHref}
        components={components[size]}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

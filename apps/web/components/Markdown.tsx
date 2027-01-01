import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const VIDEO_URL = /\.(?:mp4|webm|mov)(?:[?#].*)?$/i;

// An @handle: unicode letters/digits plus "_" and "-", not preceded by a word char or another @.
const MENTION_GLOBAL = /(^|[^\w@])(@[\p{L}\p{N}_-]+)/gu;
const MENTION_MARKDOWN = /(^|[^\w@])@([\p{L}\p{N}_-]+)/gu;

/** Wrap @handles in markdown links to #mention so they can be rendered as highlighted spans. */
function linkMentions(text: string): string {
  const parts = text.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  return parts
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(MENTION_MARKDOWN, (_match, lead: string, handle: string) =>
            `${lead}[@${handle}](#mention)`,
          ),
    )
    .join("");
}

/** Eigener Text mit fett gesetzten @Namen. Die Akzentfarbe wäre auf der dunklen Blase nicht zu lesen. */
export function MentionText({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION_GLOBAL)) {
    const index = match.index ?? 0;
    const lead = match[1];
    const handle = match[2];
    const start = index + lead.length;
    if (start > last) nodes.push(text.slice(last, start));
    nodes.push(
      <span key={start} className="font-bold">
        {handle}
      </span>,
    );
    last = start + handle.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}

/** Zeigt Text der Bots formatiert. Links auf Videos werden zum Abspielen eingebettet. */
export function Markdown({ text, highlightMentions = false }: { text: string; highlightMentions?: boolean }) {
  const body = highlightMentions ? linkMentions(text) : text;
  return (
    <div className="prose max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, href, children, ...props }) => {
            if (href === "#mention") {
              return <span className="font-medium text-accent">{children}</span>;
            }
            if (href && VIDEO_URL.test(href)) {
              return (
                <video
                  controls
                  playsInline
                  preload="metadata"
                  src={href}
                  className="max-w-xl w-full rounded-xl"
                />
              );
            }
            return (
              <a {...props} href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          img: ({ node: _node, src, alt, ...props }) => {
            if (typeof src !== "string") return null;
            return (
              <img
                {...props}
                src={src}
                alt={alt ?? ""}
                loading="lazy"
                className="max-w-md rounded-xl"
              />
            );
          },
        }}
      >
        {body}
      </ReactMarkdown>
    </div>
  );
}

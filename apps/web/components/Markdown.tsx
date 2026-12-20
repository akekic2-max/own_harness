import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const VIDEO_URL = /\.(?:mp4|webm|mov)(?:[?#].*)?$/i;

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, href, children, ...props }) => {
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
        {text}
      </ReactMarkdown>
    </div>
  );
}

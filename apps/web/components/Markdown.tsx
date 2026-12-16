import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose prose-neutral max-w-none dark:prose-invert prose-pre:bg-neutral-100 prose-pre:text-neutral-900 dark:prose-pre:bg-neutral-900 dark:prose-pre:text-neutral-100">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ a: (props) => <a {...props} target="_blank" rel="noreferrer" /> }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

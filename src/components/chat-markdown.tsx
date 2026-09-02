import ReactMarkdown from "react-markdown";

interface ChatMarkdownProps {
  content: string;
}

export function ChatMarkdown({ content }: ChatMarkdownProps) {
  return (
    <div className="chat-markdown prose prose-sm max-w-none text-foreground leading-relaxed">
      <ReactMarkdown
        components={{
          h1: ({ node, ...props }) => (
            <h1 className="text-base font-bold font-display text-foreground mt-3 mb-2 flex items-center gap-1.5 border-b border-border/40 pb-1" {...props} />
          ),
          h2: ({ node, ...props }) => (
            <h2 className="text-sm font-bold font-display text-foreground mt-3 mb-1.5 flex items-center gap-1.5 border-b border-border/30 pb-1" {...props} />
          ),
          h3: ({ node, ...props }) => (
            <h3 className="text-sm font-bold font-display text-foreground mt-2.5 mb-1.5 flex items-center gap-1.5 border-b border-border/30 pb-1" {...props} />
          ),
          h4: ({ node, ...props }) => (
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mt-3 mb-1.5" {...props} />
          ),
          p: ({ node, ...props }) => (
            <p className="my-1.5 text-xs sm:text-sm leading-relaxed text-foreground" {...props} />
          ),
          ul: ({ node, ...props }) => (
            <ul className="my-1.5 space-y-1 pl-4 list-disc text-xs sm:text-sm text-foreground" {...props} />
          ),
          ol: ({ node, ...props }) => (
            <ol className="my-1.5 space-y-1 pl-4 list-decimal text-xs sm:text-sm text-foreground" {...props} />
          ),
          li: ({ node, ...props }) => (
            <li className="text-xs sm:text-sm leading-relaxed" {...props} />
          ),
          blockquote: ({ node, ...props }) => (
            <blockquote className="border-l-2 border-primary/60 bg-primary/5 px-3 py-2 my-2 text-xs sm:text-sm rounded-r-md text-foreground/90 leading-relaxed italic" {...props} />
          ),
          code: ({ node, className, ...props }) => {
            return (
              <code
                className="bg-primary/10 text-primary font-mono text-[11px] sm:text-xs px-1.5 py-0.5 rounded border border-primary/20 font-semibold inline-block"
                {...props}
              />
            );
          },
          pre: ({ node, ...props }) => (
            <pre className="bg-muted/80 p-3 rounded-lg overflow-x-auto text-xs font-mono my-2 border border-border text-foreground" {...props} />
          ),
          a: ({ node, ...props }) => (
            <a
              className="text-primary hover:text-primary/80 underline underline-offset-2 font-medium inline-flex items-center gap-0.5 break-all"
              target="_blank"
              rel="noreferrer"
              {...props}
            />
          ),
          strong: ({ node, ...props }) => (
            <strong className="font-semibold text-foreground" {...props} />
          ),
          hr: ({ node, ...props }) => (
            <hr className="my-2 border-border" {...props} />
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

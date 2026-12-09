import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Rendu Markdown sûr : react-markdown n'interprète pas le HTML brut et filtre les URL dangereuses.
 * Les liens externes s'ouvrent avec rel="noopener noreferrer".
 */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-aflec">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children: c }) => {
            const external = typeof href === "string" && /^https?:\/\//i.test(href);
            return (
              <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                {c}
              </a>
            );
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

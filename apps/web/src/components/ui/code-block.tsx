import React from 'react';

interface CodeBlockProps {
  language: string;
  value: string;
  className?: string;
}

export function CodeBlock({ language, value, className }: CodeBlockProps) {
  return (
    <div className={`rounded-md overflow-hidden border border-border text-sm bg-[#1E1E1E] ${className || ''}`}>
      <pre className="m-0 p-4 text-[0.875rem] leading-[1.5] text-zinc-200 overflow-auto">
        <code className={`language-${language}`}>
          {value}
        </code>
      </pre>
    </div>
  );
}

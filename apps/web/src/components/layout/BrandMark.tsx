import React from "react";

export function BrandMark({
  className = "",
  textClassName = "text-primary",
}: {
  className?: string;
  textClassName?: string;
}): React.JSX.Element {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-8 w-8" />
      <span className={`font-bold text-lg tracking-tight font-mono whitespace-nowrap ${textClassName}`}>
        pdf-to-json
      </span>
    </span>
  );
}

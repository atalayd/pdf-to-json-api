import React from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-[100dvh] bg-background flex flex-col items-center justify-center text-center px-4 font-sans">
      <div className="flex items-center gap-2 mb-8 opacity-50">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-6 w-6 grayscale" />
        <span className="font-mono font-bold text-lg tracking-tight text-foreground">pdf-to-json</span>
      </div>
      <h1 className="text-6xl font-bold tracking-tight text-foreground mb-4">404</h1>
      <p className="text-xl text-muted-foreground mb-8 max-w-md">
        There is no page at this address.
      </p>
      <Link href="/">
        <Button size="lg" className="font-medium">
          Back to the start
        </Button>
      </Link>
    </div>
  );
}

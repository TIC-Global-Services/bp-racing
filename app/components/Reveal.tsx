"use client";

import { useEffect } from "react";

// Entrance motion. Content is only hidden once this script is running.
export default function Reveal() {
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = [...document.querySelectorAll<HTMLElement>("[data-rise]")];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("in");
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    for (const el of els) {
      el.classList.add("rise");
      io.observe(el);
    }
    return () => {
      io.disconnect();
      els.forEach((el) => el.classList.remove("rise", "in"));
    };
  }, []);
  return null;
}

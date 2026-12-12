"use client";

import { Hashvatar } from "hashvatar/react";
import { AVATAR_TONES, avatarSeed } from "@/lib/avatar";

// The account's picture: a still, generated avatar. Decorative, so screen readers skip it.
export function Avatar({ user, size = 32, className = "" }) {
  return (
    <span aria-hidden="true" className={`inline-block shrink-0 overflow-hidden rounded-full bg-brand-soft ${className}`} style={{ width: size, height: size }}>
      <Hashvatar hash={avatarSeed(user)} size={size} tones={AVATAR_TONES} />
    </span>
  );
}

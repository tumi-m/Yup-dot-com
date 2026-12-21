/** The large hat, cut from the same paper as the scenery. */
export function HatArt({ className = "h-full w-full" }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 180" className={className} aria-hidden>
      {/* brim, far side */}
      <ellipse cx="100" cy="146" rx="88" ry="22" fill="#202E84" />
      <ellipse cx="100" cy="142" rx="88" ry="20" fill="#3245AC" />
      {/* cone with a jaunty bent tip, lit from the left */}
      <path d="M48 142C66 98 80 60 95 30 102 14 118 4 142 12 128 15 119 23 116 36 122 72 136 106 153 142 122 153 78 153 48 142Z" fill="#3A4FD1" />
      <path d="M116 36C122 72 136 106 153 142 142 146 130 148.5 118 149.6 112 112 106 70 108 38 109 24 122 14 142 12 128 15 119 23 116 36Z" fill="#3245AC" />
      <path d="M95 30C102 14 118 4 142 12 122 10 108 18 101 34 88 62 72 104 60 145.6L48 142C66 98 80 60 95 30Z" fill="#7E9AFF" opacity="0.55" />
      {/* band */}
      <path d="M54 127C84 137 118 137 147 127L153 142C122 153 78 153 48 142Z" fill="#E0A23A" />
      <path d="M118 133.6C128 132.4 138 130.2 147 127L153 142C142 146 130 148.5 118.6 149.6Z" fill="#B27901" opacity="0.55" />
      {/* stars */}
      <path d="M101 72c1.6 12 6.4 17 19 19-12.6 2-17.4 7-19 19-1.6-12-6.4-17-19-19 12.6-2 17.4-7 19-19Z" fill="#FCD090" />
      <circle cx="80" cy="117" r="3" fill="#FCD090" />
      <circle cx="127" cy="112" r="2.4" fill="#FCD090" />
      <circle cx="99" cy="52" r="2" fill="#FCD090" />
    </svg>
  );
}

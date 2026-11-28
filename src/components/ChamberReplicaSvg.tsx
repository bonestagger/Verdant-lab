interface ChamberReplicaSvgProps {
  light: number;
  soil: number;
  soilOk: boolean;
  soilDryPct: number;
  lid: 'open' | 'closed';
  water: boolean;
  fert: boolean;
}

export function ChamberReplicaSvg({
  light,
  soil,
  soilOk,
  soilDryPct,
  lid,
  water,
  fert,
}: ChamberReplicaSvgProps) {
  const isOpen = lid === 'open';
  const isDry = !soilOk || soil < soilDryPct;
  const glowOpacity = Math.max(0.06, Math.min(0.62, (light / 100) * 0.58 + 0.04));

  return (
    <div className="relative rounded-[14px] border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#0d1019] p-3 overflow-hidden">
      <svg
        viewBox="0 0 360 250"
        className="w-full h-auto block select-none"
        role="img"
        aria-label={`Greenhouse chamber diagram: lid ${isOpen ? 'open 90 degrees' : 'sealed 0 degrees'}, light ${light} percent, soil ${soil} percent`}
      >
        <defs>
          <linearGradient id="chamberLightGlow" x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#facc15" stopOpacity={glowOpacity} />
            <stop offset="75%" stopColor="#fde047" stopOpacity={glowOpacity * 0.25} />
            <stop offset="100%" stopColor="#fde047" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="soilBarGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={isDry ? '#f87171' : '#34d399'} />
            <stop offset="100%" stopColor={isDry ? '#f59e0b' : '#4ade80'} />
          </linearGradient>
        </defs>

        {/* Top labels matching spec */}
        <text
          x="180"
          y="16"
          textAnchor="middle"
          className="fill-slate-500 dark:fill-[#8d95a8]"
          fontSize="10.5"
          fontFamily="JetBrains Mono, monospace"
        >
          Light: {light}%
        </text>
        <text
          x="346"
          y="16"
          textAnchor="end"
          className={
            isOpen
              ? 'fill-sky-500 dark:fill-[#38bdf8]'
              : 'fill-slate-500 dark:fill-[#8d95a8]'
          }
          fontSize="10.5"
          fontFamily="JetBrains Mono, monospace"
        >
          {isOpen ? 'Lid: Open (90°)' : 'Lid: Sealed (0°)'}
        </text>

        {/* Ambient sunlight glow driven by LDR light % */}
        <polygon points="122,118 238,118 282,210 78,210" fill="url(#chamberLightGlow)" />

        {/* Greenhouse house outline with gable roof */}
        <path
          d="M 80 152 L 132 118 L 228 118 L 280 152 L 280 214 L 80 214 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="text-slate-400 dark:text-[#39425a]"
          strokeLinejoin="round"
        />
        <line
          x1="80"
          y1="152"
          x2="280"
          y2="152"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="3 4"
          className="text-slate-300 dark:text-[#283044]"
        />

        {/* Hinged top lid anchored on left SERVO block — full 90° swing fits inside viewBox */}
        <g
          style={{
            transformOrigin: '132px 118px',
            transform: isOpen ? 'rotate(-90deg)' : 'rotate(0deg)',
            transition: 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <rect
            x="132"
            y="113"
            width="96"
            height="7"
            rx="3.5"
            className={
              isOpen
                ? 'fill-sky-400 dark:fill-[#38bdf8]'
                : 'fill-slate-500 dark:fill-[#eef1f5]'
            }
          />
          <circle cx="135" cy="116.5" r="2.2" className="fill-slate-900" />
        </g>

        {/* SERVO block on left hinge */}
        <rect
          x="100"
          y="108"
          width="32"
          height="14"
          rx="3"
          className="fill-slate-800 dark:fill-[#1e2436] stroke-slate-600 dark:stroke-[#465170]"
          strokeWidth="1"
        />
        <text
          x="116"
          y="117.5"
          textAnchor="middle"
          fill="#eef1f5"
          fontSize="7"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          SERVO
        </text>

        {/* Falling blue water drops when water pump is running */}
        {water && (
          <g className="animate-pulse">
            <path d="M150 134 C150 134 145 142 145 145 A5 5 0 0 0 155 145 C155 142 150 134 150 134 Z" fill="#38bdf8" />
            <path d="M180 144 C180 144 175 152 175 155 A5 5 0 0 0 185 155 C185 152 180 144 180 144 Z" fill="#38bdf8" />
            <path d="M210 136 C210 136 205 144 205 147 A5 5 0 0 0 215 147 C215 144 210 136 210 136 Z" fill="#38bdf8" />
            <path d="M165 166 C165 166 161 172 161 175 A4 4 0 0 0 169 175 C169 172 165 166 165 166 Z" fill="#7dd3fc" />
            <path d="M196 164 C196 164 192 170 192 173 A4 4 0 0 0 200 173 C200 170 196 164 196 164 Z" fill="#7dd3fc" />
          </g>
        )}

        {/* Falling amber fertiliser drops when fertiliser pump is running */}
        {fert && (
          <g className="animate-pulse">
            <circle cx="156" cy="142" r="3.5" fill="#f59e0b" />
            <circle cx="182" cy="154" r="3.8" fill="#fbbf24" />
            <circle cx="206" cy="144" r="3.5" fill="#f59e0b" />
            <circle cx="170" cy="172" r="3" fill="#fbbf24" />
            <circle cx="192" cy="170" r="3" fill="#f59e0b" />
          </g>
        )}

        {/* Plant in the center pot (perky vs drooping/yellowish when dry) */}
        <g>
          <path
            d="M 156 194 L 204 194 L 198 213 L 162 213 Z"
            className="fill-slate-700 dark:fill-[#272f45] stroke-slate-500 dark:stroke-[#475273]"
            strokeWidth="1.2"
          />
          {isDry ? (
            <g>
              <path
                d="M 180 194 Q 180 172 167 163"
                fill="none"
                stroke="#eab308"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M 178 176 Q 160 172 154 186 Q 168 188 178 176 Z"
                fill="#ca8a04"
              />
              <path
                d="M 180 182 Q 198 178 205 192 Q 191 193 180 182 Z"
                fill="#eab308"
              />
              <path
                d="M 170 166 Q 156 158 150 172 Q 164 174 170 166 Z"
                fill="#facc15"
              />
            </g>
          ) : (
            <g>
              <path
                d="M 180 194 L 180 154"
                fill="none"
                stroke="#34d399"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M 180 178 Q 160 164 154 172 Q 162 186 180 178 Z"
                fill="#34d399"
              />
              <path
                d="M 180 172 Q 202 158 208 168 Q 198 182 180 172 Z"
                fill="#4ade80"
              />
              <path
                d="M 180 156 Q 168 138 180 136 Q 192 138 180 156 Z"
                fill="#34d399"
              />
            </g>
          )}
        </g>

        {/* Bottom soil moisture bar */}
        <rect
          x="90"
          y="223"
          width="180"
          height="7"
          rx="3.5"
          className="fill-slate-200 dark:fill-[#1d2233]"
        />
        <rect
          x="90"
          y="223"
          width={Math.max(4, Math.round((Math.min(100, Math.max(0, soil)) / 100) * 180))}
          height="7"
          rx="3.5"
          fill="url(#soilBarGrad)"
        />
        <text
          x="180"
          y="244"
          textAnchor="middle"
          className="fill-slate-600 dark:fill-[#8d95a8]"
          fontSize="10.5"
          fontWeight="600"
          fontFamily="JetBrains Mono, monospace"
        >
          {soilOk ? `Soil: ${soil}%` : 'Soil: Check sensor'}
        </text>
      </svg>
    </div>
  );
}

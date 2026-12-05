import { useEffect, useRef, useState } from 'react';

interface ChamberReplicaSvgProps {
  light: number;
  soil: number;
  soilOk: boolean;
  soilDryPct: number;
  lid: 'open' | 'closed';
  /** Optional explicit servo angle setpoint (0–90°); falls back to 90° when open, 0° when closed. */
  lidAngleDeg?: number;
  water: boolean;
  fert: boolean;
  grow?: boolean;
}

const HINGE_X = 132;
const HINGE_Y = 118;
const ARC_RADIUS = 34;

export function ChamberReplicaSvg({
  light,
  soil,
  soilOk,
  soilDryPct,
  lid,
  lidAngleDeg,
  water,
  fert,
  grow = false,
}: ChamberReplicaSvgProps) {
  const targetAngle =
    typeof lidAngleDeg === 'number' && Number.isFinite(lidAngleDeg)
      ? Math.max(0, Math.min(90, lidAngleDeg))
      : lid === 'open'
        ? 90
        : 0;

  const [displayAngle, setDisplayAngle] = useState<number>(targetAngle);
  const currentAngleRef = useRef<number>(targetAngle);
  const rafRef = useRef<number | null>(null);

  // Smoothly interpolate servo angle whenever the setpoint or lid state changes
  useEffect(() => {
    const startAngle = currentAngleRef.current;
    if (Math.abs(targetAngle - startAngle) < 0.05) {
      currentAngleRef.current = targetAngle;
      setDisplayAngle(targetAngle);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      currentAngleRef.current = targetAngle;
      setDisplayAngle(targetAngle);
      return;
    }

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const delta = targetAngle - startAngle;
    // Scale duration subtly with travel distance (380 ms – 680 ms) for tactile servo inertia
    const durationMs = Math.max(380, Math.min(680, Math.abs(delta) * 7.5));
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - startTime) / durationMs));
      // Smooth cubic ease-in-out curve mimicking physical SG90/MG996R servo travel
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const nextAngle = startAngle + delta * eased;
      currentAngleRef.current = nextAngle;
      setDisplayAngle(nextAngle);
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        currentAngleRef.current = targetAngle;
        setDisplayAngle(targetAngle);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [targetAngle]);

  const roundedAngle = Math.round(displayAngle);
  const isOpen = displayAngle > 1;
  const isDry = !soilOk || soil < soilDryPct;
  const ambientOpacity = Math.max(
    0.05,
    Math.min(0.28, (light / 100) * 0.25 + 0.03),
  );
  const growOpacity = grow ? 0.34 : 0;

  // Architectural protractor sweep arc showing live interpolated servo angle
  const angleRad = (displayAngle * Math.PI) / 180;
  const arcStartX = HINGE_X + ARC_RADIUS;
  const arcStartY = HINGE_Y;
  const arcEndX = HINGE_X + Math.cos(angleRad) * ARC_RADIUS;
  const arcEndY = HINGE_Y - Math.sin(angleRad) * ARC_RADIUS;
  const sweepArcPath =
    displayAngle > 1.5
      ? `M ${arcStartX.toFixed(1)} ${arcStartY.toFixed(1)} A ${ARC_RADIUS} ${ARC_RADIUS} 0 0 0 ${arcEndX.toFixed(1)} ${arcEndY.toFixed(1)}`
      : null;

  return (
    <div className="relative rounded-md border border-[#DCD8CE] dark:border-[#2B2F2B] bg-[#EFECE6] dark:bg-[#1C1F1C] p-2.5 sm:p-3.5 overflow-hidden flex items-center justify-center">
      <svg
        viewBox="0 0 360 252"
        preserveAspectRatio="xMidYMid meet"
        className="w-full max-w-[380px] max-h-[clamp(140px,32vh,252px)] h-auto mx-auto block select-none"
        role="img"
        aria-label={`Greenhouse chamber architectural diagram: lid ${roundedAngle > 0 ? `open ${roundedAngle} degrees` : 'sealed 0 degrees'}, light ${light} percent, soil ${soil} percent`}
      >
        <defs>
          {/* Soft warm amber/sage ambient wash */}
          <linearGradient id="chamberAmbientWash" x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#C8A25A" stopOpacity={ambientOpacity} />
            <stop
              offset="65%"
              stopColor="#7E9E87"
              stopOpacity={ambientOpacity * 0.45}
            />
            <stop offset="100%" stopColor="#7E9E87" stopOpacity="0" />
          </linearGradient>

          {/* Soft warm amber/sage grow light bar beam */}
          <linearGradient id="chamberGrowBeam" x1="0.5" y1="0" x2="0.5" y2="1">
            <stop offset="0%" stopColor="#D6A456" stopOpacity={growOpacity} />
            <stop
              offset="55%"
              stopColor="#9AB494"
              stopOpacity={growOpacity * 0.4}
            />
            <stop offset="100%" stopColor="#9AB494" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Architectural baseline & subtle elevation marks */}
        <line
          x1="28"
          y1="214"
          x2="332"
          y2="214"
          stroke="currentColor"
          strokeWidth="0.75"
          className="text-[#DCD8CE] dark:text-[#2B2F2B]"
        />
        <line
          x1="56"
          y1="118"
          x2="56"
          y2="214"
          stroke="currentColor"
          strokeWidth="0.75"
          strokeDasharray="2 3"
          className="text-[#5C615B]/35 dark:text-[#8F948C]/35"
        />
        <line
          x1="52"
          y1="118"
          x2="60"
          y2="118"
          stroke="currentColor"
          strokeWidth="0.75"
          className="text-[#5C615B]/50 dark:text-[#8F948C]/50"
        />
        <line
          x1="52"
          y1="214"
          x2="60"
          y2="214"
          stroke="currentColor"
          strokeWidth="0.75"
          className="text-[#5C615B]/50 dark:text-[#8F948C]/50"
        />

        {/* Top annotations (tabular-nums prevents jitter during angle/light updates) */}
        <text
          x="16"
          y="16"
          textAnchor="start"
          className="fill-[#686D66] dark:fill-[#8F948C]"
          fontSize="9.5"
          fontFamily="JetBrains Mono, monospace"
        >
          FIG. 01
        </text>
        <text
          x="180"
          y="16"
          textAnchor="middle"
          className="fill-[#686D66] dark:fill-[#8F948C]"
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          Light: {light}%
        </text>
        <text
          x="344"
          y="16"
          textAnchor="end"
          className={
            isOpen
              ? 'fill-[#2A4734] dark:fill-[#7E9E87]'
              : 'fill-[#686D66] dark:fill-[#8F948C]'
          }
          fontSize="10"
          fontFamily="JetBrains Mono, monospace"
        >
          {roundedAngle > 0
            ? `Lid: Open (${roundedAngle}°)`
            : 'Lid: Sealed (0°)'}
        </text>

        {/* Soft ambient light cone */}
        <polygon
          points="132,120 228,120 278,214 82,214"
          fill="url(#chamberAmbientWash)"
        />

        {/* Grow light warm amber/sage cone when active */}
        {grow && (
          <polygon
            points="146,129 214,129 262,214 98,214"
            fill="url(#chamberGrowBeam)"
          />
        )}

        {/* Greenhouse architectural elevation outline */}
        <path
          d="M 80 152 L 132 118 L 228 118 L 280 152 L 280 214 L 80 214 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-[#1C1F1C] dark:text-[#EAE6DF]"
          strokeLinejoin="round"
        />
        {/* Inner structural mullions */}
        <line
          x1="80"
          y1="152"
          x2="280"
          y2="152"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeDasharray="3 4"
          className="text-[#5C615B]/55 dark:text-[#8F948C]/45"
        />
        <line
          x1="132"
          y1="152"
          x2="132"
          y2="214"
          stroke="currentColor"
          strokeWidth="0.75"
          className="text-[#5C615B]/25 dark:text-[#8F948C]/25"
        />
        <line
          x1="228"
          y1="152"
          x2="228"
          y2="214"
          stroke="currentColor"
          strokeWidth="0.75"
          className="text-[#5C615B]/25 dark:text-[#8F948C]/25"
        />

        {/* Architectural servo travel arc indicator */}
        {sweepArcPath && (
          <g>
            <path
              d={sweepArcPath}
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              strokeDasharray="2.5 2.5"
              className="text-[#2A4734]/65 dark:text-[#7E9E87]/70"
            />
            <text
              x={HINGE_X + ARC_RADIUS + 8}
              y={HINGE_Y - 12}
              textAnchor="start"
              className="fill-[#2A4734] dark:fill-[#7E9E87]"
              fontSize="8.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {roundedAngle}°
            </text>
          </g>
        )}

        {/* Suspended Grow Light fixture bar */}
        <line
          x1="154"
          y1="118"
          x2="154"
          y2="126"
          stroke="currentColor"
          strokeWidth="0.9"
          className="text-[#5C615B] dark:text-[#8F948C]"
        />
        <line
          x1="206"
          y1="118"
          x2="206"
          y2="126"
          stroke="currentColor"
          strokeWidth="0.9"
          className="text-[#5C615B] dark:text-[#8F948C]"
        />
        <rect
          x="146"
          y="125"
          width="68"
          height="4.5"
          rx="2"
          className={
            grow
              ? 'fill-[#C89B54] dark:fill-[#D6A456] stroke-[#9A5B25] dark:stroke-[#C99053]'
              : 'fill-[#DCD8CE] dark:fill-[#2B2F2B] stroke-[#5C615B] dark:stroke-[#8F948C]'
          }
          strokeWidth="0.8"
        />

        {/* Hinged top lid anchored on left SERVO block — smoothly interpolated via rAF */}
        <g transform={`rotate(${(-displayAngle).toFixed(2)} ${HINGE_X} ${HINGE_Y})`}>
          <rect
            x="132"
            y="114"
            width="96"
            height="5.5"
            rx="2"
            className={
              isOpen
                ? 'fill-[#2A4734] dark:fill-[#7E9E87]'
                : 'fill-[#1C1F1C] dark:fill-[#EAE6DF]'
            }
          />
          <circle
            cx="135"
            cy="116.75"
            r="1.8"
            className="fill-[#EFECE6] dark:fill-[#1C1F1C]"
          />
        </g>

        {/* Architectural SERVO mount on left hinge */}
        <rect
          x="100"
          y="109"
          width="32"
          height="13"
          rx="2"
          className="fill-[#F6F4EF] dark:fill-[#141614] stroke-[#5C615B] dark:stroke-[#8F948C]"
          strokeWidth="1"
        />
        <text
          x="116"
          y="117.8"
          textAnchor="middle"
          className="fill-[#1C1F1C] dark:fill-[#EAE6DF]"
          fontSize="6.5"
          fontWeight="600"
          fontFamily="JetBrains Mono, monospace"
        >
          SERVO
        </text>

        {/* Muted botanical water droplets when watering */}
        {water && (
          <g className="animate-pulse">
            <path
              d="M150 138 C150 138 146 145 146 148 A4 4 0 0 0 154 148 C154 145 150 138 150 138 Z"
              fill="#4B7B8C"
            />
            <path
              d="M180 147 C180 147 176 154 176 157 A4 4 0 0 0 184 157 C184 154 180 147 180 147 Z"
              fill="#4B7B8C"
            />
            <path
              d="M210 140 C210 140 206 147 206 150 A4 4 0 0 0 214 150 C214 147 210 140 210 140 Z"
              fill="#4B7B8C"
            />
            <path
              d="M165 168 C165 168 162 173 162 175 A3 3 0 0 0 168 175 C168 173 165 168 165 168 Z"
              fill="#6F9BAA"
            />
            <path
              d="M196 166 C196 166 193 171 193 173 A3 3 0 0 0 199 173 C199 171 196 166 196 166 Z"
              fill="#6F9BAA"
            />
          </g>
        )}

        {/* Muted ochre nutrient droplets when fertilising */}
        {fert && (
          <g className="animate-pulse">
            <circle cx="156" cy="144" r="3" fill="#9A5B25" />
            <circle cx="182" cy="155" r="3.2" fill="#C99053" />
            <circle cx="206" cy="146" r="3" fill="#9A5B25" />
            <circle cx="170" cy="173" r="2.6" fill="#C99053" />
            <circle cx="192" cy="171" r="2.6" fill="#9A5B25" />
          </g>
        )}

        {/* Botanical specimen in ceramic vessel */}
        <g>
          <path
            d="M 157 194 L 203 194 L 198 214 L 162 214 Z"
            className="fill-[#DCD8CE] dark:fill-[#2B2F2B] stroke-[#5C615B] dark:stroke-[#8F948C]"
            strokeWidth="1.2"
          />
          <line
            x1="155"
            y1="194"
            x2="205"
            y2="194"
            stroke="currentColor"
            strokeWidth="1.5"
            className="text-[#5C615B] dark:text-[#8F948C]"
          />
          {isDry ? (
            <g>
              <path
                d="M 180 194 Q 180 173 168 165"
                fill="none"
                stroke="#9A5B25"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M 178 178 Q 160 174 155 186 Q 168 188 178 178 Z"
                fill="#B0743A"
                fillOpacity="0.85"
                stroke="#9A5B25"
                strokeWidth="0.9"
              />
              <path
                d="M 180 183 Q 197 179 204 191 Q 191 192 180 183 Z"
                fill="#C99053"
                fillOpacity="0.85"
                stroke="#9A5B25"
                strokeWidth="0.9"
              />
              <path
                d="M 170 167 Q 157 160 152 172 Q 164 174 170 167 Z"
                fill="#C99053"
                fillOpacity="0.8"
                stroke="#9A5B25"
                strokeWidth="0.9"
              />
            </g>
          ) : (
            <g>
              <path
                d="M 180 194 L 180 154"
                fill="none"
                className="stroke-[#2A4734] dark:stroke-[#7E9E87]"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M 180 179 Q 161 166 155 173 Q 163 186 180 179 Z"
                className="fill-[#2A4734]/80 dark:fill-[#7E9E87]/80 stroke-[#2A4734] dark:stroke-[#7E9E87]"
                strokeWidth="0.9"
              />
              <path
                d="M 180 173 Q 200 160 206 169 Q 197 182 180 173 Z"
                className="fill-[#2E5A3C]/75 dark:fill-[#7E9E87]/90 stroke-[#2A4734] dark:stroke-[#7E9E87]"
                strokeWidth="0.9"
              />
              <path
                d="M 180 156 Q 170 140 180 137 Q 190 140 180 156 Z"
                className="fill-[#2A4734]/85 dark:fill-[#7E9E87]/85 stroke-[#2A4734] dark:stroke-[#7E9E87]"
                strokeWidth="0.9"
              />
            </g>
          )}
        </g>

        {/* Architectural soil moisture scale */}
        <rect
          x="88"
          y="225"
          width="184"
          height="5"
          rx="2"
          className="fill-[#DCD8CE] dark:fill-[#2B2F2B]"
        />
        <rect
          x="88"
          y="225"
          width={Math.max(
            4,
            Math.round((Math.min(100, Math.max(0, soil)) / 100) * 184),
          )}
          height="5"
          rx="2"
          className={
            isDry
              ? 'fill-[#9A5B25] dark:fill-[#C99053]'
              : 'fill-[#2A4734] dark:fill-[#7E9E87]'
          }
        />
        <text
          x="180"
          y="245"
          textAnchor="middle"
          className="fill-[#686D66] dark:fill-[#8F948C]"
          fontSize="10"
          fontWeight="500"
          fontFamily="JetBrains Mono, monospace"
        >
          {soilOk ? `Soil: ${soil}%` : 'Soil: Check probe'}
        </text>
      </svg>
    </div>
  );
}

<script lang="ts">
  // Pixel terraces are deterministic so the prerender and client match.
  const ridge = (base: number, scale: number, seed: number) =>
    Array.from({ length: 56 }, (_, i) => {
      const y = Math.round(
        base +
          scale * (Math.sin(i * 0.34 + seed) + 0.5 * Math.cos(i * 0.74) + 0.3 * Math.sin(i * 3)) +
          Math.max(0, 24 - i) * 1.2,
      );
      return 'H' + i * 4 + 'V' + y;
    }).join('');
</script>

<svg class="land" viewBox="0 0 220 72" aria-hidden="true" shape-rendering="crispEdges">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="#277465" stop-opacity="0" /><stop offset="1" stop-color="#99e68b" />
    </linearGradient>
    <linearGradient id="fade">
      <stop stop-color="white" stop-opacity="0" /><stop offset=".55" stop-color="white" />
    </linearGradient>
    <mask id="f"><rect width="220" height="72" fill="url(#fade)" /></mask>
    <g id="pine">
      <path fill="#102e2a" d="M-1 0v-9h2v9z" /><path
        fill="currentColor"
        d="M-7-4v-3h2v-3h2v-1h-2v-3h2v-3h2v-4h2v4h2v3h2v3H3v1h2v3h2v3z"
      /><path fill="#aee785" opacity=".24" d="M-1-21h2v6h-2v3h-4v-2h2v-3h2zM-5-10h5v2h-3v2h-4v-1h2z" />
    </g>
  </defs>
  <g mask="url(#f)">
    <rect width="220" height="72" fill="url(#sky)" />
    {#each Array(27) as _, i}<rect
        x={(i * 43) % 216}
        y={(i * 17) % 32}
        width="0.7"
        height="0.7"
        fill="#d4febb"
        opacity=".6"
      />{/each}
    <rect x="151" y="18" width="15" height="15" fill="#fffec6" /><rect
      x="147"
      y="14"
      width="23"
      height="23"
      fill="#fff4ad"
      opacity=".15"
    />
    <path
      d="M70 28h11v-2h14v2h6v2H70zM156 28h17v-2h9v4h-26zM110 15h12v-2h6v2h6v1h-24z"
      fill="#dbffdf"
      opacity=".55"
    />
    <path d={'M0 72' + ridge(41, 7, 3) + 'V72Z'} fill="#47947a" />
    <path d={'M0 72' + ridge(49, 6, 1) + 'V72Z'} fill="#24695c" />
    {#each [74, 89, 97, 116, 128, 144, 170, 185, 194, 211] as x, i}<use
        href="#pine"
        transform={'translate(' +
          x +
          ' ' +
          (57 + (i % 3) * 3) +
          ') scale(' +
          (0.6 + (i % 4) * 0.22) +
          ')'}
        color="#184e43"
      />{/each}
    <path fill="#143e39" d="M0 72h55V59h30v3h15v-5h14v-4h22v3h12v6h26v-6h15v-8h31v24z" />
    <path
      fill="#68ae62"
      d="M88 62h12v-5h14v-4h22v3h12v2h-14v-3h-18v4h-14v5H88zM174 56h15v-8h31v3h-29v7h-17z"
    />
    <use href="#pine" transform="translate(107 57) scale(1.25)" color="#165441" />
    <use href="#pine" transform="translate(123 53) scale(1.8)" color="#124837" />
    <use href="#pine" transform="translate(136 56) scale(.9)" color="#113d32" />
    <use href="#pine" transform="translate(195 49) scale(1.55)" color="#103b30" />
    <use href="#pine" transform="translate(211 49) scale(2.25)" color="#103326" />
    <path fill="#0a2624" d="M0 72h73v-6h13v-3h14v3h6v3h38v-3h22v-4h14v-2h20v-4h20v16z" />
  </g>
</svg>

<style>
  .land {
    height: 100%;
    position: absolute;
    right: 0;
    bottom: 0;
    max-width: 65%;
    pointer-events: none;
    object-fit: contain;
  }
  @media (max-width: 760px) {
    .land {
      max-width: none;
      width: 390px;
      right: -65px;
      opacity: 0.48;
      bottom: -18px;
    }
  }
</style>

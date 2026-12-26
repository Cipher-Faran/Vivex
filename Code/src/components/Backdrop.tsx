// Warm ember backdrop: slow aurora blobs, a fading grid and a film of noise.
export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-bg" />
      <div className="vf-aurora absolute inset-0">
        <div className="absolute -top-48 left-[6%] size-[40rem] rounded-full bg-accent/25 blur-[130px] animate-aurora-a" />
        <div className="absolute -right-32 top-1/3 size-[34rem] rounded-full bg-accent-2/20 blur-[130px] animate-aurora-b" />
        <div className="absolute -bottom-64 left-1/3 size-[36rem] rounded-full bg-accent-3/15 blur-[140px] animate-aurora-c" />
      </div>
      <div className="absolute inset-0 grid-lines opacity-70" />
      <div className="absolute inset-0 noise" />
    </div>
  )
}

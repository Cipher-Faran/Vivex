import { AnimatePresence } from 'motion/react'
import { useCallback, useState } from 'react'

import { Backdrop } from './components/Backdrop'
import { Onboarding } from './components/Onboarding'
import { Toaster } from './components/Toaster'
import { WindowBar } from './components/WindowBar'
import { buildSession } from './lib/engine'
import { cloudError } from './lib/examiner'
import type { VivaSession } from './lib/engine'
import type { Project } from './lib/files'
import type { ModeId, Track } from './lib/usePrefs'
import { readPref, useCloudStatus, useLang, useOnline, useTheme, useToasts, writePref } from './lib/usePrefs'
import { Launchpad } from './screens/Launchpad'
import { Session } from './screens/Session'

type Active = { session: VivaSession; cloudAvailable: boolean; run: number }

export function App() {
  const { theme, toggleTheme } = useTheme()
  const { lang, setLang } = useLang()
  const online = useOnline()
  const cloud = useCloudStatus()
  const { toasts, notify, dismiss } = useToasts()
  const [active, setActive] = useState<Active | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [projectName, setProjectName] = useState<string | null>(null)
  const [guideOpen, setGuideOpen] = useState(() => readPref<'open' | 'skip'>('vivex:onboard', ['open', 'skip'], 'open') === 'open')

  const start = useCallback(
    async (project: Project, mode: ModeId, track: Track) => {
      setPreparing(true)
      try {
        const built = await buildSession(project, mode, lang, track)
        if (built.questions.length === 0) {
          notify('No viva questions could be built from these files. Add more code and try again.', 'warn')
          return
        }
        if (!built.cloudAvailable) {
          const reason = cloudError()
          notify(
            reason
              ? `Cloud examiner did not answer: ${reason} This session uses the local fallback.`
              : 'Cloud examiner is not connected. This session uses the local fallback.',
            'info',
          )
          void cloud.refresh()
        }
        setActive((prev) => ({
          session: { project, mode, track, questions: built.questions },
          cloudAvailable: built.cloudAvailable,
          run: (prev?.run ?? 0) + 1,
        }))
      } catch {
        notify('Could not build the viva session. Please try again.', 'warn')
      } finally {
        setPreparing(false)
      }
    },
    [cloud, lang, notify],
  )

  const restart = useCallback(() => {
    if (!active) return
    void start(active.session.project, active.session.mode, active.session.track)
  }, [active, start])

  const openGuide = useCallback(() => setGuideOpen(true), [])
  const closeGuide = useCallback((dontShowAgain: boolean) => {
    if (dontShowAgain) writePref('vivex:onboard', 'skip')
    setGuideOpen(false)
  }, [])

  return (
    <>
      <Backdrop />
      {active ? (
        <div key={active.run} className="min-h-screen">
          <Session
            session={active.session}
            cloudAvailable={active.cloudAvailable}
            lang={lang}
            onLangChange={setLang}
            theme={theme}
            onToggleTheme={toggleTheme}
            onExit={() => setActive(null)}
            onRestart={restart}
            notify={notify}
          />
        </div>
      ) : (
        <div className="mx-auto flex min-h-screen w-full max-w-[1200px] flex-col px-3 pb-6 pt-3 sm:px-6 sm:pb-10 sm:pt-5">
          <WindowBar
            online={online}
            cloudReady={cloud.ready}
            cloudChecking={cloud.checking}
            projectName={projectName}
            theme={theme}
            onToggleTheme={toggleTheme}
            lang={lang}
            onLangChange={setLang}
            onOpenGuide={openGuide}
          />
          <Launchpad
            online={online}
            cloudReady={cloud.ready}
            cloudChecking={cloud.checking}
            notify={notify}
            preparing={preparing}
            onStart={start}
            onOpenGuide={openGuide}
            onProjectName={setProjectName}
          />
          <footer className="mt-9 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center text-[11px] text-faint">
            <span>Vivex · AI Viva Examiner</span>
            <span className="hidden sm:inline">·</span>
            <span>Powered by Gemini and Groq · Local fallback when the cloud is unavailable.</span>
            <button type="button" onClick={openGuide} className="font-medium text-accent-2 underline-offset-2 hover:underline">
              Setup video & API key
            </button>
          </footer>
        </div>
      )}

      <AnimatePresence>
        {guideOpen && (
          <Onboarding
            key="onboarding"
            cloudReady={cloud.ready}
            checking={cloud.checking}
            serverReady={cloud.serverReady}
            userKey={cloud.userKey}
            cloudError={cloud.error}
            onClose={closeGuide}
            onConnect={cloud.connect}
            onDisconnect={cloud.disconnect}
            onRefresh={() => void cloud.refresh()}
            notify={notify}
          />
        )}
      </AnimatePresence>

      <Toaster toasts={toasts} onDismiss={dismiss} />
    </>
  )
}

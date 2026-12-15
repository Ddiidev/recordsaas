import { useState, useEffect, useCallback, useRef } from 'react'

type Device = { id: string; name: string }

async function fetchBrowserDevices(kind: 'videoinput' | 'audioinput'): Promise<Device[]> {
  try {
    // Request permission so the browser includes device labels.
    const stream = await navigator.mediaDevices.getUserMedia({ [kind === 'videoinput' ? 'video' : 'audio']: true })
    stream.getTracks().forEach((track) => track.stop())
  } catch (error) {
    console.warn(`Could not get media permissions for ${kind}:`, error)
  }
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices
    .filter((device) => device.kind === kind)
    .map((device) => ({
      id: device.deviceId,
      name: device.label || `Unnamed ${kind === 'videoinput' ? 'Webcam' : 'Microphone'}`,
    }))
}

export const useDeviceManager = () => {
  const [platform, setPlatform] = useState<NodeJS.Platform | null>(null)
  const [webcams, setWebcams] = useState<Device[]>([])
  const [mics, setMics] = useState<Device[]>([])
  const [windowsAudioDevices, setWindowsAudioDevices] = useState<{ id: string; name: string; isDefault: boolean }[]>([])
  const [isInitializing, setIsInitializing] = useState(true)
  const [isLoadingWindowsAudio, setIsLoadingWindowsAudio] = useState(false)
  const loading = useRef(false)

  const loadAll = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    setIsInitializing(true)
    let windowsAudioProbe: Promise<void> | undefined

    try {
      const currentPlatform = await window.electronAPI.getPlatform()
      setPlatform(currentPlatform)

      if (currentPlatform === 'win32') {
        setIsLoadingWindowsAudio(true)
        windowsAudioProbe = window.electronAPI.getWindowsAudioDevices()
          .then(setWindowsAudioDevices)
          .catch((error) => console.warn('Could not load Windows audio devices:', error))
          .finally(() => setIsLoadingWindowsAudio(false))
        const { video, audio } = await window.electronAPI.getDshowDevices()
        const toDevice = ({ alternativeName, name }: { alternativeName: string; name: string }) => ({
          id: alternativeName,
          name,
        })
        setWebcams(video.map(toDevice))
        setMics(audio.map(toDevice))
      } else {
        const [video, audio] = await Promise.all([fetchBrowserDevices('videoinput'), fetchBrowserDevices('audioinput')])
        setWebcams(video)
        setMics(audio)
      }
    } catch (error) {
      console.error('Failed to load devices:', error)
    } finally {
      setIsInitializing(false)
      await windowsAudioProbe
      loading.current = false
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  return { platform, webcams, mics, windowsAudioDevices, isInitializing, isLoadingWindowsAudio, reload: loadAll }
}

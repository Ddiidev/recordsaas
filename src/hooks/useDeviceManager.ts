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
  const loading = useRef(false)

  const loadAll = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    setIsInitializing(true)

    try {
      const currentPlatform = await window.electronAPI.getPlatform()
      setPlatform(currentPlatform)

      if (currentPlatform === 'win32') {
        const [{ video, audio }, outputs] = await Promise.all([
          window.electronAPI.getDshowDevices(),
          window.electronAPI.getWindowsAudioDevices(),
        ])
        const toDevice = ({ alternativeName, name }: { alternativeName: string; name: string }) => ({
          id: alternativeName,
          name,
        })
        setWebcams(video.map(toDevice))
        setMics(audio.map(toDevice))
        setWindowsAudioDevices(outputs)
      } else {
        const [video, audio] = await Promise.all([fetchBrowserDevices('videoinput'), fetchBrowserDevices('audioinput')])
        setWebcams(video)
        setMics(audio)
      }
    } catch (error) {
      console.error('Failed to load devices:', error)
    } finally {
      loading.current = false
      setIsInitializing(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  return { platform, webcams, mics, windowsAudioDevices, isInitializing, reload: loadAll }
}

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getLocalWorkspaceSettings, migrateToLocalWorkspace, putLocalWorkspaceSettings } from './db';
import { defaultSettings, type UserSettings } from './types';

export const LOCAL_WORKSPACE_ID = 'elluri-local-workspace';

interface LocalWorkspace {
  id: string;
  settings: UserSettings;
}

interface WorkspaceContext {
  workspace: LocalWorkspace;
  ready: boolean;
  error: string | null;
  update: (patch: Partial<Pick<LocalWorkspace, 'settings'>>) => Promise<void>;
}

const Workspace = createContext<WorkspaceContext | null>(null);

export function LocalWorkspaceProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<LocalWorkspace>(() => ({
    id: LOCAL_WORKSPACE_ID,
    settings: { ...defaultSettings },
  }));
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    migrateToLocalWorkspace(LOCAL_WORKSPACE_ID)
      .then(async () => {
        let settings = await getLocalWorkspaceSettings();
        if (!settings) {
          let legacySettings: string | null = null;
          try {
            legacySettings = localStorage.getItem('elluri.local-settings');
          } catch (storageError) {
            console.error('Could not read the previous local workspace settings.', storageError);
            dispatchEvent(new CustomEvent('er-toast', { detail: { kind: 'error', text: 'Previous settings could not be read from this browser.' } }));
          }
          if (legacySettings) {
            try {
              settings = { ...defaultSettings, ...(JSON.parse(legacySettings) as Partial<UserSettings>) };
            } catch (settingsError) {
              throw new Error(`Could not migrate previous workspace settings: ${String(settingsError)}`);
            }
            await putLocalWorkspaceSettings(settings);
            try {
              localStorage.removeItem('elluri.local-settings');
            } catch (storageError) {
              console.error('Could not remove the previous local workspace settings.', storageError);
            }
          }
        }
        if (settings) setWorkspace((current) => ({ ...current, settings: { ...defaultSettings, ...settings } }));
        try {
          localStorage.removeItem('elluri.session');
        } catch (storageError) {
          console.error('Could not clear the old local session token.', storageError);
        }
        setReady(true);
      })
      .catch((migrationError: unknown) => setError(String(migrationError)));
  }, []);

  const update = useCallback(async (patch: Partial<Pick<LocalWorkspace, 'settings'>>) => {
    const settings = { ...workspace.settings, ...patch.settings };
    try {
      await putLocalWorkspaceSettings(settings);
    } catch (storageError) {
      console.error('Could not save local workspace settings.', storageError);
      dispatchEvent(new CustomEvent('er-toast', { detail: { kind: 'error', text: 'Could not save settings in this browser.' } }));
      return;
    }
    setWorkspace((current) => ({ ...current, settings }));
  }, [workspace.settings]);

  return <Workspace.Provider value={{ workspace, ready, error, update }}>{children}</Workspace.Provider>;
}

export function useLocalWorkspace() {
  const workspace = useContext(Workspace);
  if (!workspace) throw new Error('useLocalWorkspace must be used within LocalWorkspaceProvider.');
  return workspace;
}

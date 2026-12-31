import { useState, useEffect, useRef, useMemo } from 'react';
import {
  Plus,
  Trash2,
  Copy,
  Play,
  Pause,
  Search,
  Download,
  Upload,
  Terminal,
  Check,
  X,
  Eye,
  EyeOff
} from 'lucide-react';
import {
  GetEnvSchemes,
  SaveEnvScheme,
  DeleteEnvScheme,
  DuplicateEnvScheme,
  SetSchemeEnabled,
  ExportSchemes,
  ExportScheme,
  ImportSchemes,
  ImportSchemeData,
  ReloadCurrentScheme,
  GetEnabledSchemes,
  GetAllDisabledVars,
  GetAllHiddenVars,
  SetVarEnabled,
  SetVarHidden,
  SaveVar,
  SaveFileToPath,
  SaveFileDialog,
  GetVersion,
  CheckUpdate,
  DownloadUpdate,
  ApplyUpdate,
} from '../wailsjs/go/main/App';
import { WindowMinimise, WindowToggleMaximise, WindowIsMaximised, ClipboardSetText, Quit } from '../wailsjs/runtime/runtime';
import type { EnvVar } from './types';
import { main } from '../wailsjs/go/models';

type VarDraft = {
  originalKey: string;
  key: string;
  value: string;
  originalValue: string;
  isNew?: boolean;
  focusField: 'key' | 'value';
  unsaved: boolean;
};

function App() {
  const [schemes, setSchemes] = useState<Record<string, Record<string, string>>>({});
  const [selectedScheme, setSelectedScheme] = useState<string>('');
  const [enabledSchemes, setEnabledSchemes] = useState<string[]>([]);
  const [disabledVars, setDisabledVars] = useState<Record<string, string[]>>({});
  const [newSchemeName, setNewSchemeName] = useState('');
  const [drafts, setDrafts] = useState<Record<string, VarDraft>>({});
  const handledRef = useRef<Record<string, boolean>>({});
  const nextNewDraftId = useRef(1);
  const [newVarKey, setNewVarKey] = useState('');
  const [newVarValue, setNewVarValue] = useState('');
  const [showNewVarInput, setShowNewVarInput] = useState(false);
  const [message, setMessage] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [hiddenVars, setHiddenVars] = useState<Record<string, string[]>>({});
  const [showDuplicateDialog, setShowDuplicateDialog] = useState(false);
  const [duplicatingScheme, setDuplicatingScheme] = useState<string>('');
  const [duplicateNewName, setDuplicateNewName] = useState('');
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [importFileContent, setImportFileContent] = useState<string>('');
  const [importNewName, setImportNewName] = useState('');
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [exportFilePath, setExportFilePath] = useState('');
  const [exportingScheme, setExportingScheme] = useState<string>('');
  const [isMaximised, setIsMaximised] = useState(false);
  const [appVersion, setAppVersion] = useState('');
  const [updateInfo, setUpdateInfo] = useState<{ version: string; downloadUrl: string; htmlUrl: string; size: number; available: boolean } | null>(null);
  const [updateState, setUpdateState] = useState<'idle' | 'checking' | 'downloading' | 'error'>('idle');
  const [updateDismissed, setUpdateDismissed] = useState(false);

  const checkForUpdate = async () => {
    setUpdateState('checking');
    try {
      const info = await CheckUpdate();
      setUpdateInfo(info.available ? info : null);
      setUpdateDismissed(false);
      setUpdateState('idle');
    } catch (err) {
      setUpdateState('error');
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo) return;
    setUpdateState('downloading');
    try {
      await DownloadUpdate(updateInfo.downloadUrl);
      await ApplyUpdate();
      Quit();
    } catch (err) {
      setUpdateState('error');
      showMessage('Update failed — please download manually');
    }
  };

  useEffect(() => {
    loadSchemes();
    WindowIsMaximised().then(setIsMaximised);
    GetVersion().then(setAppVersion);
    checkForUpdate();
  }, []);

  useEffect(() => {
    const syncMaximised = () => {
      WindowIsMaximised().then(setIsMaximised);
    };
    window.addEventListener('focus', syncMaximised);
    return () => window.removeEventListener('focus', syncMaximised);
  }, []);

  const handleToggleMaximise = () => {
    WindowToggleMaximise();
    WindowIsMaximised().then(setIsMaximised);
  };

  useEffect(() => {
    setDrafts({});
    handledRef.current = {};
  }, [selectedScheme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen((open) => !open);
        setSearchKeyword('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  const showMessage = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(''), 3000);
  };

  const loadSchemes = async () => {
    try {
      const schemesData = await GetEnvSchemes();
      setSchemes(schemesData);
      const schemeNames = Object.keys(schemesData);
      if (schemeNames.length > 0 && !selectedScheme) {
        setSelectedScheme(schemeNames[0]);
      }
      // Load the enabled scheme list
      const enabled = await GetEnabledSchemes();
      setEnabledSchemes(enabled || []);
      // Load the disabled variable keys of every scheme
      const disabled = await GetAllDisabledVars();
      setDisabledVars(disabled || {});
      // Load the masked variable keys of every scheme
      const hidden = await GetAllHiddenVars();
      setHiddenVars(hidden || {});
    } catch (err) {
      showMessage('Failed to load schemes');
    }
  };

  // Get current scheme's environment variables
  const currentSchemeVars = selectedScheme ? schemes[selectedScheme] || {} : {};

  const isVarDisabled = (scheme: string, key: string) => (disabledVars[scheme] || []).includes(key);

  const isValueRevealed = (scheme: string, key: string) => !(hiddenVars[scheme] || []).includes(key);
  const toggleValueReveal = async (scheme: string, key: string) => {
    const revealed = isValueRevealed(scheme, key);
    try {
      await SetVarHidden(scheme, key, revealed);
      const next = { ...hiddenVars };
      const list = next[scheme] || [];
      next[scheme] = revealed ? [...list, key] : list.filter((k) => k !== key);
      setHiddenVars(next);
    } catch (err) {
      showMessage('Failed to update value visibility');
    }
  };
  const copyText = async (text: string, label: string) => {
    try {
      await ClipboardSetText(text);
      showMessage(`Copied ${label}`);
    } catch (err) {
      showMessage('Failed to copy');
    }
  };

  const handleToggleVar = async (scheme: string, key: string) => {
    try {
      const nextEnabled = !isVarDisabled(scheme, key);
      await SetVarEnabled(scheme, key, nextEnabled);
      const next = { ...disabledVars };
      const list = next[scheme] || [];
      next[scheme] = nextEnabled ? list.filter((k) => k !== key) : [...list, key];
      setDisabledVars(next);
      showMessage(nextEnabled ? `Enabled ${key}` : `Disabled ${key}`);
    } catch (err) {
      showMessage('Failed to toggle variable');
    }
  };
  const envVars: EnvVar[] = Object.entries(currentSchemeVars).map(([key, value]) => ({ key, value }));

  // Filter environment variables by search keyword within current scheme
  const filteredEnvVars = envVars.filter(env =>
    env.key.toLowerCase().includes(searchKeyword.toLowerCase()) ||
    env.value.toLowerCase().includes(searchKeyword.toLowerCase())
  );

  const isSearching = searchOpen && searchKeyword.trim().length > 0;

  const searchGroups = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    if (!kw) return [];
    return Object.keys(schemes)
      .map((scheme) => ({
        scheme,
        hits: Object.entries(schemes[scheme] || {})
          .filter(([key, value]) => key.toLowerCase().includes(kw) || value.toLowerCase().includes(kw))
          .map(([key, value]) => ({ key, value, disabled: isVarDisabled(scheme, key) })),
      }))
      .filter((group) => group.hits.length > 0);
  }, [schemes, disabledVars, searchKeyword]);

  const searchHitCount = searchGroups.reduce((sum, group) => sum + group.hits.length, 0);

  const highlightMatch = (text: string, keyword: string) => {
    const kw = keyword.trim();
    if (!kw) return text;
    const lower = text.toLowerCase();
    const target = kw.toLowerCase();
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    let hit = lower.indexOf(target, cursor);
    while (hit !== -1) {
      if (hit > cursor) parts.push(text.slice(cursor, hit));
      parts.push(<mark key={hit} className="bg-yellow-200 rounded-sm">{text.slice(hit, hit + kw.length)}</mark>);
      cursor = hit + kw.length;
      hit = lower.indexOf(target, cursor);
    }
    if (cursor < text.length) parts.push(text.slice(cursor));
    return parts;
  };

  const jumpToScheme = (scheme: string, key?: string) => {
    setSearchKeyword('');
    setSelectedScheme(scheme);
    if (!key) return;
    setTimeout(() => {
      const target = Array.from(document.querySelectorAll('[data-var-key]'))
        .find((node) => node.getAttribute('data-var-key') === key);
      target?.scrollIntoView({ block: 'center' });
    }, 50);
  };

  const updateDraft = (id: string, patch: Partial<VarDraft>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  };

  const removeDraft = (id: string) => {
    handledRef.current[id] = true;
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const openEdit = (env: EnvVar, focusField: 'key' | 'value') => {
    handledRef.current[env.key] = false;
    setDrafts((prev) => ({
      ...prev,
      [env.key]: {
        originalKey: env.key,
        key: env.key,
        value: env.value,
        originalValue: env.value,
        focusField,
        unsaved: false,
      },
    }));
  };

  const openCopyVar = (env: EnvVar) => {
    let candidate = `${env.key}_copy`;
    let suffix = 2;
    while (schemes[selectedScheme]?.[candidate]) {
      candidate = `${env.key}_copy${suffix++}`;
    }

    const id = `__new__${nextNewDraftId.current++}`;
    handledRef.current[id] = false;
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        originalKey: candidate,
        key: candidate,
        value: env.value,
        originalValue: env.value,
        isNew: true,
        focusField: 'key',
        unsaved: false,
      },
    }));
  };

  const handleSaveDraft = async (id: string) => {
    const draft = drafts[id];
    if (!draft || handledRef.current[id]) return;
    const key = draft.key.trim();
    if (!key) {
      showMessage('Variable key cannot be empty');
      return;
    }

    handledRef.current[id] = true;
    try {
      if (draft.isNew) {
        const latest = await GetEnvSchemes();
        await SaveEnvScheme(selectedScheme, { ...(latest[selectedScheme] || {}), [key]: draft.value });
        await ReloadCurrentScheme(selectedScheme);
      } else {
        await SaveVar(selectedScheme, draft.originalKey, key, draft.value);
        if (key !== draft.originalKey) {
          const next = { ...disabledVars };
          const list = next[selectedScheme] || [];
          next[selectedScheme] = list.map((k) => (k === draft.originalKey ? key : k));
          setDisabledVars(next);
          const nextHidden = { ...hiddenVars };
          const hList = nextHidden[selectedScheme] || [];
          nextHidden[selectedScheme] = hList.map((k) => (k === draft.originalKey ? key : k));
          setHiddenVars(nextHidden);
        }
      }

      removeDraft(id);
      showMessage(`Set ${key}`);
      loadSchemes();
    } catch (err) {
      handledRef.current[id] = false;
      showMessage('Failed to set variable');
    }
  };

  const handleEditBlur = (id: string, e: React.FocusEvent<HTMLDivElement>) => {
    const draft = drafts[id];
    if (!draft || handledRef.current[id]) return;
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;

    // Blur without changes simply cancels this draft
    const key = draft.key.trim();
    if (key === draft.originalKey && draft.value === draft.originalValue) {
      removeDraft(id);
      return;
    }

    // Keep this edit row open and show a red unsaved warning instead of auto-saving
    updateDraft(id, { unsaved: true });
  };

  const handleDeleteEnvVar = async (key: string) => {
    try {
      const updatedSchemes = { ...schemes };
      if (updatedSchemes[selectedScheme]) {
        delete updatedSchemes[selectedScheme][key];
        setSchemes(updatedSchemes);
        await SaveEnvScheme(selectedScheme, updatedSchemes[selectedScheme]);
        await ReloadCurrentScheme(selectedScheme);
        showMessage(`Deleted ${key}`);
        loadSchemes();
      }
    } catch (err) {
      showMessage('Failed to delete');
    }
  };

  const handleSaveScheme = async () => {
    if (!newSchemeName.trim()) {
      showMessage('Please enter scheme name');
      return;
    }
    try {
      await SaveEnvScheme(newSchemeName, {});
      showMessage(`Saved scheme: ${newSchemeName}`);
      setNewSchemeName('');
      loadSchemes();
      setSelectedScheme(newSchemeName);
    } catch (err) {
      showMessage('Failed to save scheme');
    }
  };

  const handleDeleteScheme = async (name: string) => {
    try {
      await DeleteEnvScheme(name);
      showMessage(`Deleted scheme: ${name}`);
      loadSchemes();
      if (selectedScheme === name) {
        setSelectedScheme('');
      }
    } catch (err) {
      showMessage('Failed to delete scheme');
    }
  };

  const handleDuplicateSchemeClick = (name: string) => {
    setDuplicatingScheme(name);
    setDuplicateNewName(name + '_copy');
    setShowDuplicateDialog(true);
  };

  const handleConfirmDuplicate = async () => {
    if (!duplicateNewName.trim()) {
      showMessage('Please enter new scheme name');
      return;
    }
    try {
      await DuplicateEnvScheme(duplicatingScheme, duplicateNewName);
      showMessage(`Duplicated as: ${duplicateNewName}`);
      setShowDuplicateDialog(false);
      setDuplicatingScheme('');
      setDuplicateNewName('');
      loadSchemes();
    } catch (err) {
      showMessage('Failed to duplicate scheme');
    }
  };

  const handleToggleScheme = async (name: string) => {
    try {
      const nextEnabled = !enabledSchemes.includes(name);
      await SetSchemeEnabled(name, nextEnabled);
      setSelectedScheme(name);
      showMessage(nextEnabled ? `Enabled ${name}` : `Disabled ${name}`);
      loadSchemes();
    } catch (err) {
      showMessage('Failed to toggle scheme');
    }
  };

  const handleExport = async () => {
    if (!selectedScheme) {
      showMessage('Please select a scheme first');
      return;
    }
    try {
      const filePath = await SaveFileDialog(
        main.DialogOptions.createFrom({
          DefaultFilename: `${selectedScheme}.json`,
          Title: 'Export Scheme',
          Filters: [{ DisplayName: 'JSON Files', Pattern: '*.json' }],
        })
      );
      if (!filePath) return; // User cancelled

      const json = await ExportScheme(selectedScheme);
      await SaveFileToPath(filePath, json);
      showMessage(`Exported ${selectedScheme}`);
    } catch (err) {
      showMessage('Failed to export');
    }
  };

  const handleImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportFileContent(text);
      setImportNewName(file.name.replace('.json', ''));
      setShowImportDialog(true);
    } catch (err) {
      showMessage('Failed to read file');
    }
  };

  const handleConfirmImport = async () => {
    try {
      await ImportSchemeData(importFileContent, importNewName);
      showMessage(`Imported ${importNewName}`);
      setShowImportDialog(false);
      setImportFileContent('');
      setImportNewName('');
      loadSchemes();
      setSelectedScheme(importNewName);
    } catch (err) {
      showMessage('Failed to import');
    }
  };
  const handleAddNewVar = async () => {
    if (!newVarKey.trim()) {
      showMessage('Please enter variable name');
      return;
    }
    try {
      const updatedSchemes = { ...schemes };
      if (!updatedSchemes[selectedScheme]) {
        updatedSchemes[selectedScheme] = {};
      }
      updatedSchemes[selectedScheme][newVarKey] = newVarValue;
      setSchemes(updatedSchemes);
      await SaveEnvScheme(selectedScheme, updatedSchemes[selectedScheme]);
      await ReloadCurrentScheme(selectedScheme);
      showMessage(`Added ${newVarKey}`);
      setNewVarKey('');
      setNewVarValue('');
      setShowNewVarInput(false);
      loadSchemes();
    } catch (err) {
      showMessage('Failed to add');
    }
  };

  const renderEditRow = (id: string, scheme: string = selectedScheme) => {
    const draft = drafts[id];
    const revealed = isValueRevealed(scheme, draft.originalKey);
    const border = draft.unsaved
      ? 'border-red-400 focus:ring-red-100'
      : 'border-blue-300 focus:ring-blue-100';

    return (
      <div
        className={`grid grid-cols-12 gap-4 px-6 py-3.5 items-center text-sm ${draft.unsaved ? 'bg-red-50/50' : 'bg-blue-50/30'}`}
        onBlur={(e) => handleEditBlur(id, e)}
      >
        <div className="col-span-3">
          <input
            className={`w-full px-2 py-1 bg-white/50 border rounded focus:outline-none focus:ring-2 font-mono text-slate-700 font-medium ${border}`}
            value={draft.key}
            onChange={(e) => updateDraft(id, { key: e.target.value })}
            autoFocus={draft.focusField === 'key'}
            onKeyDown={(e) => e.key === 'Enter' && handleSaveDraft(id)}
          />
        </div>
        <div className="col-span-7">
          <input
            type={revealed ? 'text' : 'password'}
            className={`w-full px-2 py-1 bg-white/50 border rounded focus:outline-none focus:ring-2 font-mono text-slate-600 ${border}`}
            value={draft.value}
            onChange={(e) => updateDraft(id, { value: e.target.value })}
            autoFocus={draft.focusField === 'value'}
            onKeyDown={(e) => e.key === 'Enter' && handleSaveDraft(id)}
          />
          {draft.unsaved && (
            <div className="text-xs text-red-500 mt-1">Unsaved changes — click ✓ to save or ✖ to discard</div>
          )}
        </div>
        <div className="col-span-2 flex justify-end gap-1">
          <button
            type="button"
            onClick={() => toggleValueReveal(scheme, draft.originalKey)}
            className="p-1 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded"
            title={revealed ? 'Hide value' : 'Show value'}
          >
            {revealed ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
          <button onClick={() => handleSaveDraft(id)} className="p-1 text-green-600 hover:bg-green-50 rounded" title="Save">
            <Check size={16} />
          </button>
          <button onClick={() => removeDraft(id)} className="p-1 text-slate-400 hover:bg-slate-100 rounded" title="Cancel">
            <X size={16} />
          </button>
        </div>
      </div>
    );
  };

  const renderSearchResults = () => (
    <div className="space-y-4">
      {searchGroups.map(({ scheme, hits }) => (
          <div key={scheme} className="bg-white/60 backdrop-blur-xl rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
              <div className="px-5 py-2.5 bg-slate-50/60 border-b border-slate-200/60 flex items-center justify-between">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-slate-700">
                      <span className={`w-2 h-2 rounded-full ${enabledSchemes.includes(scheme) ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' : 'bg-slate-300'}`}></span>
                      <span>{scheme}</span>
                      <span className="text-slate-400 font-medium">
                          · {hits.length} {hits.length === 1 ? 'hit' : 'hits'} · {enabledSchemes.includes(scheme) ? 'Active' : 'Paused'}
                      </span>
                  </div>
                  <button
                      onClick={() => jumpToScheme(scheme)}
                      className="px-2.5 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold hover:bg-blue-100 transition-colors"
                  >
                      Open
                  </button>
              </div>
              <div className="grid grid-cols-12 gap-4 px-5 py-2 bg-slate-50/30 border-b border-slate-100 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  <div className="col-span-3">Key</div>
                  <div className="col-span-7">Value</div>
                  <div className="col-span-2 text-right">Actions</div>
              </div>
              <div className="divide-y divide-slate-100">
                  {hits.map((hit) => (
                      <div key={hit.key} className={`group grid grid-cols-12 gap-4 px-5 py-3 items-center text-sm hover:bg-slate-50 transition-colors ${hit.disabled ? 'opacity-50' : ''}`}>
                          <div
                              className={`col-span-3 font-mono font-medium text-slate-700 truncate cursor-pointer hover:text-blue-600 flex items-center gap-1 ${hit.disabled ? 'line-through' : ''}`}
                              title={`${hit.key} (click to open in ${scheme})`}
                              onClick={() => jumpToScheme(scheme, hit.key)}
                          >
                              <span className="truncate">{highlightMatch(hit.key, searchKeyword)}</span>
                              <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); copyText(hit.key, 'key'); }}
                                  className="shrink-0 p-0.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded"
                                  title="Copy key"
                              >
                                  <Copy size={13} />
                              </button>
                          </div>
                          <div
                              className="col-span-7 font-mono text-slate-600 truncate cursor-pointer hover:text-blue-600 flex items-center gap-1"
                              title={isValueRevealed(scheme, hit.key) ? hit.value : 'Hidden value (click to open in its scheme)'}
                              onClick={() => jumpToScheme(scheme, hit.key)}
                          >
                              <span className={`truncate ${isValueRevealed(scheme, hit.key) ? '' : 'tracking-widest text-slate-400'}`}>
                                  {isValueRevealed(scheme, hit.key) ? highlightMatch(hit.value, searchKeyword) : '••••••••'}
                              </span>
                              <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); copyText(hit.value, 'value'); }}
                                  className="shrink-0 p-0.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded"
                                  title="Copy value"
                              >
                                  <Copy size={13} />
                              </button>
                          </div>
                          <div className="col-span-2 flex justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                  onClick={() => toggleValueReveal(scheme, hit.key)}
                                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md"
                                  title={isValueRevealed(scheme, hit.key) ? 'Hide value' : 'Show value'}
                              >
                                  {isValueRevealed(scheme, hit.key) ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                              <button
                                  onClick={() => handleToggleVar(scheme, hit.key)}
                                  className="p-1.5 text-slate-400 hover:text-green-600 hover:bg-green-50 rounded-md"
                                  title={hit.disabled ? 'Enable variable' : 'Disable variable'}
                              >
                                  {hit.disabled ? <Play size={16} /> : <Pause size={16} />}
                              </button>
                              <button
                                  onClick={() => jumpToScheme(scheme, hit.key)}
                                  className="px-1 text-blue-600 hover:bg-blue-50 rounded-md text-xs font-medium whitespace-nowrap"
                                  title="Go to variable in its scheme"
                              >
                                  Go to
                              </button>
                          </div>
                      </div>
                  ))}
              </div>
          </div>
      ))}
      {searchHitCount === 0 && (
          <div className="py-12 text-center text-slate-400 bg-white/60 rounded-xl border border-slate-200/60">
              No matching variables in any scheme
          </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen w-full text-slate-900 font-sans selection:bg-blue-100 selection:text-blue-900 overflow-hidden bg-transparent">
      {/* Main Window Container with rounded corners */}
      <div className={`flex flex-col h-full w-full bg-white overflow-hidden ${isMaximised ? '' : 'rounded-2xl shadow-2xl border border-slate-200/50'}`}>
        {/* Custom Title Bar - macOS Style */}
        <div
          className={`h-11 bg-white/90 backdrop-blur-2xl border-b border-slate-200/60 flex items-center justify-between pl-20 pr-4 shadow-sm ${isMaximised ? '' : 'rounded-t-2xl'}`}
          style={{ '--wails-draggable': 'drag' } as any}
          onDoubleClick={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            handleToggleMaximise();
          }}
        >
          {/* Left side - macOS traffic lights area */}
          <div className="absolute left-6 top-1/2 -translate-y-1/2 flex items-center gap-2" style={{ '--wails-draggable': 'no-drag' } as any}>
            <button
              onClick={() => Quit()}
              className="w-3 h-3 rounded-full bg-red-500 hover:bg-red-600 transition-colors shadow-sm flex items-center justify-center group"
              title="Close (hide to tray)"
            >
              <span className="text-[9px] font-bold leading-none text-red-950 opacity-0 group-hover:opacity-100">×</span>
            </button>
            <button
              onClick={() => WindowMinimise()}
              className="w-3 h-3 rounded-full bg-yellow-500 hover:bg-yellow-600 transition-colors shadow-sm flex items-center justify-center group"
              title="Minimize"
            >
              <span className="text-[9px] font-bold leading-none text-yellow-950 opacity-0 group-hover:opacity-100">−</span>
            </button>
            <button
              onClick={() => handleToggleMaximise()}
              className="w-3 h-3 rounded-full bg-green-500 hover:bg-green-600 transition-colors shadow-sm flex items-center justify-center group"
              title={isMaximised ? 'Restore' : 'Maximize'}
            >
              <span className="text-[9px] font-bold leading-none text-green-950 opacity-0 group-hover:opacity-100">
                  {isMaximised ? '⤢' : '+'}
              </span>
            </button>
          </div>
          
          {/* Center - App Title */}
          <div className="flex-1 flex items-center justify-center">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 bg-gradient-to-br from-blue-600 to-cyan-600 rounded-md flex items-center justify-center text-white shadow-sm">
                <Terminal size={14} />
              </div>
              <span className="font-semibold text-sm text-slate-700 select-none">SwitchEnvs</span>
            </div>
          </div>
          
          {/* Right side - version / manual update check */}
          <div className="w-20 flex justify-end" style={{ '--wails-draggable': 'no-drag' } as any}>
              <button
                  onClick={checkForUpdate}
                  className="px-2 py-1 rounded-md bg-slate-100 hover:bg-blue-50 text-[11px] font-mono text-slate-500 hover:text-blue-700 transition-colors"
                  title={updateState === 'checking' ? 'Checking for updates...' : 'Check for updates'}
              >
                  v{appVersion || '...'}
              </button>
          </div>
        </div>

        {/* Global Search Bar - Ctrl+F to toggle, spans sidebar and main content */}
        {searchOpen && (
            <div className="h-14 bg-blue-50/40 border-b border-blue-100 px-6 flex items-center gap-3 shrink-0">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input
                        ref={searchInputRef}
                        type="text"
                        placeholder="Search variables across all schemes..."
                        value={searchKeyword}
                        onChange={(e) => setSearchKeyword(e.target.value)}
                        className="w-full pl-10 pr-4 py-2 bg-white border border-blue-200 rounded-lg text-sm focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all shadow-sm"
                    />
                </div>
                {isSearching && (
                    <span className="px-3 py-1 rounded-full bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold whitespace-nowrap">
                        {searchHitCount} hits / {searchGroups.length} {searchGroups.length === 1 ? 'scheme' : 'schemes'}
                    </span>
                )}
                <button
                    onClick={() => { setSearchOpen(false); setSearchKeyword(''); }}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-slate-500 hover:text-slate-800 hover:bg-blue-100/70 rounded-lg text-xs transition-colors whitespace-nowrap"
                    title="Close search (Ctrl+F)"
                >
                    <span className="font-mono text-[10px] text-slate-400">Ctrl+F</span>
                    <X size={16} />
                </button>
            </div>
        )}

        {/* Update Banner */}
        {updateInfo && !updateDismissed && (
            <div className="bg-blue-50 border-b border-blue-200 px-6 py-2.5 flex items-center justify-between gap-3 shrink-0">
                <span className="text-xs text-blue-800">
                    New version <b>v{updateInfo.version}</b> is available — click Update to download and restart automatically.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        onClick={handleInstallUpdate}
                        disabled={updateState === 'downloading'}
                        className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-60 transition-colors"
                    >
                        {updateState === 'downloading' ? 'Downloading...' : 'Update now'}
                    </button>
                    <button
                        onClick={() => setUpdateDismissed(true)}
                        className="px-2.5 py-1 rounded-md text-blue-700 hover:bg-blue-100 text-xs font-medium transition-colors"
                    >
                        Later
                    </button>
                </div>
            </div>
        )}

        {/* Content Area */}
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar */}
          <aside className="w-72 bg-white/60 backdrop-blur-2xl border-r border-slate-200/50 flex flex-col shadow-sm z-10">
          {/* Header */}
          <div className="p-5 border-b border-slate-100/50 flex items-center gap-3">
              <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white shadow-sm">
                  <Terminal size={18} />
              </div>
              <h1 className="font-bold text-xl tracking-tight text-slate-800">SwitchEnvs</h1>
          </div>
  
          {/* Scheme List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-1">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 px-3 mt-2">Schemes</div>
              {Object.keys(schemes).map((name) => (
                  <div
                      key={name}
                      onClick={() => jumpToScheme(name)}
                      className={`
                          group flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-200
                          ${selectedScheme === name && !isSearching
                              ? 'bg-blue-50 text-blue-700 border border-blue-100 shadow-sm'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'}
                      `}
                  >
                      <div className="flex items-center gap-3 overflow-hidden">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${enabledSchemes.includes(name) ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' : 'bg-slate-300'}`}></span>
                          <span className="truncate font-medium text-sm">{name}</span>
                      </div>
                      
                      {/* Hover Actions */}
                      <div className={`flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity ${selectedScheme === name ? 'opacity-100' : ''}`}>
                           <button
                              onClick={(e) => { e.stopPropagation(); handleToggleScheme(name); }}
                              className="p-1.5 hover:bg-white hover:text-green-600 rounded-md transition-colors hover:shadow-sm"
                              title={enabledSchemes.includes(name) ? 'Disable this scheme' : 'Enable this scheme'}
                          >
                              {enabledSchemes.includes(name) ? <Pause size={14} /> : <Play size={14} />}
                          </button>
                          <button 
                              onClick={(e) => { e.stopPropagation(); handleDuplicateSchemeClick(name); }}
                              className="p-1.5 hover:bg-white hover:text-blue-600 rounded-md transition-colors hover:shadow-sm"
                              title="Duplicate"
                          >
                              <Copy size={14} />
                          </button>
                          <button 
                              onClick={(e) => { e.stopPropagation(); handleDeleteScheme(name); }}
                              className="p-1.5 hover:bg-white hover:text-red-500 rounded-md transition-colors hover:shadow-sm"
                              title="Delete"
                          >
                              <Trash2 size={14} />
                          </button>
                      </div>
                  </div>
              ))}
              
               {Object.keys(schemes).length === 0 && (
                  <div className="text-center py-8 text-slate-400 text-sm">
                      No schemes yet, please create one
                  </div>
              )}
          </div>
  
          {/* New Scheme Input */}
          <div className="p-4 border-t border-slate-100/50 bg-transparent">
              <div className="flex items-center gap-2 bg-white/50 border border-slate-200/60 rounded-lg px-3 py-2 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100 transition-all shadow-sm">
                  <input
                      type="text"
                      placeholder="New scheme name..."
                      className="flex-1 bg-transparent border-none outline-none text-sm min-w-0"
                      value={newSchemeName}
                      onChange={(e) => setNewSchemeName(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleSaveScheme()}
                  />
                  <button 
                      onClick={handleSaveScheme}
                      className="p-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                      disabled={!newSchemeName.trim()}
                  >
                      <Plus size={16} />
                  </button>
              </div>
          </div>
      </aside>
  
          {/* Main Content */}
          <main className="flex-1 flex flex-col overflow-hidden bg-white">
          {/* Top Bar */}
          <header className="h-16 border-b border-slate-200 bg-white px-6 flex items-center justify-between shadow-sm z-10">
              <div className="flex items-center gap-4">
                   <h2 className="text-lg font-bold text-slate-800 tracking-tight">
                      {isSearching ? 'Search Results' : (selectedScheme || 'No scheme selected')}
                   </h2>
                   {isSearching ? (
                       <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold border border-blue-200">
                          All Schemes
                       </span>
                   ) : selectedScheme && enabledSchemes.includes(selectedScheme) && (
                       <span className="px-2.5 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-bold border border-green-200 flex items-center gap-1.5">
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                          </span>
                          Currently Active
                       </span>
                   )}
              </div>
              
              <div className="flex items-center gap-2">
                   <button 
                      onClick={handleExport}
                      className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors border border-transparent hover:border-slate-200"
                   >
                      <Download size={16} />
                      Export
                   </button>
                   <label className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer border border-transparent hover:border-slate-200">
                      <Upload size={16} />
                      Import
                      <input type="file" accept=".json" onChange={handleImport} className="hidden" />
                   </label>
                   <button
                      onClick={() => setShowNewVarInput(true)}
                      disabled={!selectedScheme}
                      className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium shadow-sm transition-all hover:shadow-md active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                   >
                      <Plus size={16} />
                      Add Variable
                   </button>
              </div>
          </header>

          {isSearching && (
              <div className="px-6 py-3 bg-slate-50/60 border-b border-slate-100">
                  <span className="text-xs text-slate-500">
                      Searching all {Object.keys(schemes).length} schemes (including disabled variables) · Click <b>Open</b> or <b>Go to</b> to edit in its scheme
                  </span>
              </div>
          )}
  
          {/* Content Area */}
          <div className="flex-1 overflow-y-auto px-6 pb-6">
              {isSearching ? renderSearchResults() : (
              <>
              {/* Add New Var Form */}
              {showNewVarInput && (
                  <div className="mb-4 p-4 bg-white/60 backdrop-blur-xl border border-blue-200/60 rounded-xl shadow-sm animate-in fade-in slide-in-from-top-2">
                      <div className="flex items-center gap-3">
                           <input
                              type="text"
                              placeholder="Variable name (KEY)"
                              value={newVarKey}
                              onChange={(e) => setNewVarKey(e.target.value)}
                              className="flex-1 px-3 py-2 bg-white/50 border border-slate-200/60 rounded-lg text-sm focus:outline-none focus:border-blue-500 transition-colors font-mono"
                              autoFocus
                          />
                          <span className="text-slate-400 font-bold">=</span>
                           <input
                              type="text"
                              placeholder="Variable value (VALUE)"
                              value={newVarValue}
                              onChange={(e) => setNewVarValue(e.target.value)}
                              className="flex-1 px-3 py-2 bg-white/50 border border-slate-200/60 rounded-lg text-sm focus:outline-none focus:border-blue-500 transition-colors font-mono"
                          />
                          <button 
                              onClick={handleAddNewVar}
                              className="p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                          >
                              <Check size={18} />
                          </button>
                          <button 
                              onClick={() => setShowNewVarInput(false)}
                              className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg transition-colors"
                          >
                              <X size={18} />
                          </button>
                      </div>
                  </div>
              )}
  
              {/* Variable List */}
              <div className="bg-white/60 backdrop-blur-xl rounded-xl border border-slate-200/60 shadow-sm overflow-hidden">
                  <div className="grid grid-cols-12 gap-4 px-6 py-3 bg-slate-50/30 border-b border-slate-200/60 text-xs font-bold text-slate-500 uppercase tracking-wider">
                      <div className="col-span-3">Key</div>
                      <div className="col-span-7">Value</div>
                      <div className="col-span-2 text-right">Actions</div>
                  </div>
                  
                  <div className="divide-y divide-slate-100">
                      {Object.keys(drafts).filter((id) => drafts[id].isNew).map((id) => renderEditRow(id))}
                      {filteredEnvVars.map((env) => (
                          <div key={env.key} data-var-key={env.key} className={drafts[env.key]
                              ? 'group'
                              : `group grid grid-cols-12 gap-4 px-6 py-3.5 items-center hover:bg-slate-50 transition-colors text-sm ${isVarDisabled(selectedScheme, env.key) ? 'opacity-50' : ''}`}>
                               {drafts[env.key] ? renderEditRow(env.key) : (
                                  <>
                                      <div
                                          className="col-span-3 font-mono font-medium text-slate-700 truncate cursor-text select-all hover:text-blue-600 transition-colors flex items-center gap-1"
                                          title={`${env.key} (click to edit)`}
                                          onClick={() => openEdit(env, 'key')}
                                      >
                                          <span className="truncate">{env.key}</span>
                                          <button
                                              type="button"
                                              onClick={(e) => { e.stopPropagation(); copyText(env.key, 'key'); }}
                                              className="shrink-0 p-0.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                                              title="Copy key"
                                          >
                                              <Copy size={13} />
                                          </button>
                                      </div>
                                      <div
                                          className="col-span-7 font-mono text-slate-600 truncate cursor-text select-all flex items-center gap-1"
                                          title={isValueRevealed(selectedScheme, env.key) ? env.value : 'Hidden value (click to edit)'}
                                          onClick={() => openEdit(env, 'value')}
                                      >
                                          <span className={`truncate ${isValueRevealed(selectedScheme, env.key) ? '' : 'tracking-widest text-slate-400'}`}>
                                              {isValueRevealed(selectedScheme, env.key) ? env.value : '••••••••'}
                                          </span>
                                          <button
                                              type="button"
                                              onClick={(e) => { e.stopPropagation(); copyText(env.value, 'value'); }}
                                              className="shrink-0 p-0.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                                              title="Copy value"
                                          >
                                              <Copy size={13} />
                                          </button>
                                      </div>
                                      <div className="col-span-2 flex justify-end gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                          <button
                                              onClick={() => toggleValueReveal(selectedScheme, env.key)}
                                              className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                                              title={isValueRevealed(selectedScheme, env.key) ? 'Hide value' : 'Show value'}
                                          >
                                              {isValueRevealed(selectedScheme, env.key) ? <EyeOff size={16} /> : <Eye size={16} />}
                                          </button>
                                          <button
                                              onClick={() => openCopyVar(env)}
                                              className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-md transition-colors"
                                              title="Copy variable"
                                          >
                                              <Copy size={16} />
                                          </button>
                                          <button
                                              onClick={() => handleToggleVar(selectedScheme, env.key)}
                                              className="p-1.5 text-slate-400 hover:text-green-600 hover:bg-green-50 rounded-md transition-colors"
                                              title={isVarDisabled(selectedScheme, env.key) ? 'Enable variable' : 'Disable variable'}
                                          >
                                              {isVarDisabled(selectedScheme, env.key) ? <Play size={16} /> : <Pause size={16} />}
                                          </button>
                                          <button
                                              onClick={() => handleDeleteEnvVar(env.key)}
                                              className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors"
                                              title="Delete variable"
                                          >
                                              <Trash2 size={16} />
                                          </button>
                                      </div>
                                  </>
                               )}
                          </div>
                      ))}
                      
                      {filteredEnvVars.length === 0 && (
                          <div className="py-12 text-center text-slate-400">
                              No environment variables
                          </div>
                      )}
                  </div>
              </div>
              </>
              )}
          </div>
      </main>
        </div> {/* End Content Area */}
      </div> {/* End Main Window Container */}
  
      {/* Modals & Toasts */}
      {showDuplicateDialog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 backdrop-blur-sm">
              <div className="bg-white rounded-xl shadow-2xl border border-slate-100 p-6 w-96 animate-in zoom-in-95 duration-200">
                  <h3 className="text-lg font-bold text-slate-800 mb-2">Duplicate Scheme</h3>
                  <p className="text-slate-500 text-sm mb-4">
                      Duplicate scheme <span className="font-medium text-slate-700 bg-slate-100 px-1 rounded">{duplicatingScheme}</span> as:
                  </p>
                  <input
                      type="text"
                      value={duplicateNewName}
                      onChange={(e) => setDuplicateNewName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg mb-6 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      autoFocus
                      onKeyDown={(e) => e.key === 'Enter' && handleConfirmDuplicate()}
                  />
                  <div className="flex justify-end gap-3">
                      <button 
                          onClick={() => setShowDuplicateDialog(false)}
                          className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                          Cancel
                      </button>
                      <button 
                          onClick={handleConfirmDuplicate}
                          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm"
                      >
                          Confirm
                      </button>
                  </div>
              </div>
          </div>
      )}

      {showImportDialog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 backdrop-blur-sm">
              <div className="bg-white rounded-xl shadow-2xl border border-slate-100 p-6 w-96 animate-in zoom-in-95 duration-200">
                  <h3 className="text-lg font-bold text-slate-800 mb-2">Import Scheme</h3>
                  <p className="text-slate-500 text-sm mb-4">
                      Enter a name for the imported scheme:
                  </p>
                  <input
                      type="text"
                      value={importNewName}
                      onChange={(e) => setImportNewName(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg mb-6 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      autoFocus
                      onKeyDown={(e) => e.key === 'Enter' && handleConfirmImport()}
                  />
                  <div className="flex justify-end gap-3">
                      <button
                          onClick={() => {
                              setShowImportDialog(false);
                              setImportFileContent('');
                              setImportNewName('');
                          }}
                          className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                          Cancel
                      </button>
                      <button
                          onClick={handleConfirmImport}
                          className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-sm"
                      >
                          Import
                      </button>
                  </div>
              </div>
          </div>
      )}

      {message && (
          <div className="fixed bottom-6 right-6 z-50 bg-slate-800/90 backdrop-blur text-white px-4 py-3 rounded-lg shadow-xl text-sm font-medium animate-in slide-in-from-bottom-5 fade-in duration-300 flex items-center gap-2 border border-slate-700/50">
              <div className="w-2 h-2 rounded-full bg-green-400 shadow-[0_0_8px_rgba(74,222,128,0.5)]"></div>
              {message}
          </div>
      )}
    </div>
  );
}

export default App;

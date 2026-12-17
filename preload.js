"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld("chofox", {
  getState: () => invoke("chofox:get-state"),

  newTab: () => invoke("chofox:new-tab"),
  activateTab: id => invoke("chofox:activate-tab", id),
  closeTab: id => invoke("chofox:close-tab", id),

  navigate: (id, input) => invoke("chofox:navigate", id, input),
  back: id => invoke("chofox:back", id),
  forward: id => invoke("chofox:forward", id),
  reload: id => invoke("chofox:reload", id),
  home: id => invoke("chofox:home", id),

  search: (query, category, page) =>
    invoke("chofox:search", query, category, page),

  openSearchResult: (id, url) =>
    invoke("chofox:open-search-result", id, url),

  addBookmark: id => invoke("chofox:add-bookmark", id),
  removeBookmark: id => invoke("chofox:remove-bookmark", id),
  openBookmark: url => invoke("chofox:open-bookmark", url),

  openHistory: url => invoke("chofox:open-history", url),
  clearHistory: () => invoke("chofox:clear-history"),

  addSpeedDial: item => invoke("chofox:add-speed-dial", item),
  removeSpeedDial: id => invoke("chofox:remove-speed-dial", id),
  openSpeedDial: url => invoke("chofox:open-speed-dial", url),

  layout: (sidebar, bar) => invoke("chofox:layout", sidebar, bar),
  panel: name => invoke("chofox:panel", name),
  windowAction: action => invoke("chofox:window", action),

  football: query => invoke("chofox:futebol", query),

  ui: (name, value) => invoke("chofox:ui", name, value),
  onUi: callback => ipcRenderer.on("chofox:ui", (_event, message) => callback(message)),

  onState(callback) {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("chofox:state", listener);
    return () => ipcRenderer.removeListener("chofox:state", listener);
  },

  onInternalPage(callback) {
    const listener = (_event, page) => callback(page);
    ipcRenderer.on("chofox:internal-page", listener);
    return () => ipcRenderer.removeListener("chofox:internal-page", listener);
  },

  onNavigationError(callback) {
    const listener = (_event, error) => callback(error);
    ipcRenderer.on("chofox:navigation-error", listener);
    return () => ipcRenderer.removeListener("chofox:navigation-error", listener);
  }
});
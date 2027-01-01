/* Human Error: the track list. Edit this file to add or rename tracks.
   After adding an mp3 to /audio, run: python3 tools/make_peaks.py */

window.HE_GENRES = [
  { id: "action", name: "Action", page: "action.html" },
  { id: "dark-fantasy", name: "Dark Fantasy", page: "dark-fantasy.html" },
  { id: "platform", name: "Platform", page: "platform.html" },
  { id: "exploration", name: "Exploration", page: "exploration.html" },
  { id: "horror", name: "Horror", page: "horror.html" },
  { id: "space-opera", name: "Space Opera", page: "space-opera.html" }
];

window.HE_TRACKS = [
  { id: "action-1", genre: "action", title: "Action 01", note: "Stealthy and menacing", file: "audio/action-1.mp3", dur: 70 },
  { id: "action-2", genre: "action", title: "Action 02", note: "Stealthy and menacing", file: "audio/action-2.mp3", dur: 64 },
  { id: "dark-fantasy", genre: "dark-fantasy", title: "Dark Fantasy", note: "", file: "audio/dark-fantasy.mp3", dur: 67 },
  { id: "platform", genre: "platform", title: "Platform", note: "", file: "audio/platform.mp3", dur: 60 },
  { id: "exploration", genre: "exploration", title: "Road Trip", note: "Exploration", file: "audio/exploration.mp3", dur: 58 },
  { id: "horror", genre: "horror", title: "Horror", note: "", file: "audio/horror.mp3", dur: 73 },
  { id: "space-opera", genre: "space-opera", title: "Space Opera", note: "", file: "audio/space-opera.mp3", dur: 53 }
];

/* Links. The site has no email button; only the YouTube link is used. */
window.HE_CONTACT = {
  email: "",
  youtube: "https://www.youtube.com/@AmbientMusic404"
};

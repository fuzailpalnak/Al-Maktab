/** The words of the help pages. A name in them (Take notes, Aa, Also) is what the button in the app says: change both together. */
export interface Topic { id: string; icon: "edit" | "person" | "book" | "search" | "cards" | "list" | "cloud"; title: string; about: string; items: { on: string; text: string; /** A page to open */ link?: string }[] }
export const HELP: Topic[] = [
  { id: "take", icon: "edit", title: "Take a note", about: "On a word, a few words, or a title", items: [
    { on: "Your first note", text: "On a book, tap Take notes and choose your teacher. Tap a word, write what you learned, then tap Save." },
    { on: "On several words, or a whole text", text: "Slide your finger across the words. A whole text works the same way: slide from its first word to its last." },
    { on: "On a title", text: "Tap or slide across a title, just like the text." },
    { on: "Read a note again", text: "Words with notes are marked. Tap one, and its notes open with the teacher, the day and the time." },
    { on: "Change or delete a note", text: "Tap the marked word, then the pencil beside the note. Change the words and tap Save, or tap Delete." },
    { on: "Also noted in…", text: "This line under a text means you took notes on it in another book. Tap it to read them there and then." },
    { on: "Saved by mistake?", text: "Tap Undo right after saving." },
  ] },
  { id: "teach", icon: "person", title: "Choose your teacher", about: "One book with one teacher, or several", items: [
    { on: "When you open a book", text: "The app asks who you are studying with. Your new notes are kept under that name." },
    { on: "Someone new", text: "The first time, type the name of your teacher. For one more, tap Another teacher. After that both are in the list." },
    { on: "Change it during a lesson", text: "Tap the name under the title of the book." },
    { on: "One note from two teachers", text: "While writing, tap the name beside Save, then Also." },
    { on: "A note under the wrong name", text: "Tap the marked word, then the name under the note, and choose the right one." },
  ] },
  { id: "study", icon: "book", title: "Study your notes", about: "Go through a book, note by note", items: [
    { on: "Start", text: "On a book, tap Study. You see every text that has notes. Tap one, or start from the first. A book without notes has nothing to study yet." },
    { on: "Go on", text: "Next, and the arrow on its left, take you from text to text. Nothing can be changed by accident here." },
    { on: "Only one teacher", text: "Tap a name above the list to see only what that teacher taught." },
    { on: "Notes from your other books", text: "When another book has the same verse or hadith, also in slightly other words, your notes from there follow under its name." },
  ] },
  { id: "find", icon: "search", title: "Find a note", about: "Search in all your notes", items: [
    { on: "All your notes", text: "Notes, at the bottom, lists every text you took notes on, with the name of each book and your note in it. The newest is first." },
    { on: "Search", text: "Type a word at the top of Notes. The list then shows only the notes that fit." },
    { on: "What you can type", text: "A word from your note, a word of the Arabic or Urdu text, or the name of a teacher or a book. Arabic works without the vowel signs." },
    { on: "See everything on one text", text: "Tap it in the list. All its notes open together, book by book, each with the text as that book has it." },
    { on: "Same as another?", text: "Two texts are nearly alike, and the app is not sure. Open the text, compare the words, and tap Yes, the same or No, different." },
    { on: "Link two texts yourself", text: "Open one of them in Notes, tap Link another text, and choose the other. Unlink takes them apart again. Nothing is lost either way." },
  ] },
  { id: "rev", icon: "cards", title: "Revise", about: "Remember first, then check", items: [
    { on: "Start a round", text: "Tap Revise, at the bottom, then Start revising. With several books you can also choose one." },
    { on: "Remember", text: "You see a text without your notes. Say to yourself what you learned, then tap Show my notes." },
    { on: "How did it go?", text: "Tap I knew it, and the star lights up a little more. Tap Ask me again, and the text comes back at the end." },
    { on: "Next time", text: "Texts you have not remembered yet come first, then those you saw longest ago." },
  ] },
  { id: "book", icon: "list", title: "Books and reading", about: "Get books, text size, night page", items: [
    { on: "Get a book", text: "On My books, tap Get a book at the bottom and choose a library: that of Sheikh Abu Zaid, or Shamela. The book stays on your phone, so it opens without internet." },
    { on: "A book from Shamela", text: "Choose Shamela Library, type the name of the book in Arabic, and tap Add. Under each name you see its author." },
    { on: "A long book from Shamela", text: "Its contents open first. Tap a chapter to get it, or the arrow beside it to see what is inside. Get all brings the whole book, while the app stays open." },
    { on: "Text size, Urdu, Roman and night", text: "In a book, tap Aa at the top." },
    { on: "Go to another chapter", text: "Tap the list at the top of the book." },
    { on: "Footnotes", text: "A small number after a word has a footnote. It opens under the text." },
    { on: "The Quran text", text: "Verses in your books are recognised with the text of the Tanzil Project, tanzil.net.", link: "https://tanzil.net" },
    { on: "Remove a book", text: "On the book, tap the bin, then Remove book. Your notes in it are deleted too, and the app tells you first how many there are. You can get the book again at any time, but not the notes." },
    { on: "Delete the notes, keep the book", text: "Tap the bin on the book, then Delete the notes, keep the book." },
  ] },
  { id: "safe", icon: "cloud", title: "Account and backup", about: "Where your notes are kept", items: [
    { on: "Are my notes backed up?", text: "Tap the person at the top of My books. It says where your notes are and when they were last backed up." },
    { on: "Without internet", text: "Take notes as usual. With backup, they are sent when the internet is back." },
    { on: "A new phone", text: "With backup, sign in with the same Google account, and your books and notes are there. Of a long book from Shamela, the pages with your notes come back." },
    { on: "Notes on this phone only", text: "If your account has no backup yet, keep the app installed, as your notes live in it." },
  ] },
];

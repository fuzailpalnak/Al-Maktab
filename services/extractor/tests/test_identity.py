from almaktab.extract.identity import Verse, core, likeness, shingles, verse_of
from almaktab.extract.text import to_search


def alike(a: str, b: str, same_verse: bool = False) -> float:
    return likeness(set(shingles(core(to_search(a)))), set(shingles(core(to_search(b)))), same_verse)


SECTS = "قَالَ ﷺ: تَفْتَرِقُ أُمَّتِي عَلَى ثَلَاثٍ وَسَبْعِينَ مِلَّةً كُلُّهُمْ فِي النَّارِ إِلَّا مِلَّةً وَاحِدَةً قَالُوا وَمَنْ هِيَ يَا رَسُولَ اللهِ؟ قَالَ مَا أَنَا عَلَيْهِ وَأَصْحَابِي"


def test_a_hadith_is_one_text_with_or_without_its_narrator():
    other = ("عَنْ عَبْدِ اللهِ بْنِ عَمْرٍو قَالَ، قَالَ رَسُوْلُ اللهِ ﷺ: وَتَفْتَرِقُ اُمَّتِي عَلَى ثَلَاثٍ وَسَبْعِينَ مِلَّةً، "
             "كُلُّهُمْ فِي النَّارِ اِلَّا مِلَّةً وَاحِدَةً، قَالُوا: وَمَنْ هِيَ يَا رَسُولَ اللهِ؟ قَالَ: «مَا اَنَا عَلَيْهِ وَاَصْحَابِي»")
    assert alike(SECTS, other)


def test_shared_honorifics_do_not_make_texts_alike():
    assert not alike("قال رسول الله ﷺ: الدين النصيحة", "قال رسول الله ﷺ: الطهور شطر الإيمان")


def test_quoting_part_of_a_hadith_is_not_the_same_text():
    assert not alike(SECTS, "كُلُّهُمْ فِي النَّارِ إِلَّا مِلَّةً وَاحِدَةً")


def test_part_of_a_verse_is_the_verse_when_both_say_which_it_is():
    whole = "وَالسَّابِقُونَ الأَوَّلُونَ مِنَ الْمُهَاجِرِينَ وَالأَنصَارِ وَالَّذِينَ اتَّبَعُوهُم بِإِحْسَانٍ رَّضِيَ اللّهُ عَنْهُمْ وَرَضُوا عَنْهُ"
    part = "قال تعالى: وَالَّذِينَ اتَّبَعُوهُمْ بِإِحْسَانٍ رَضِيَ اللهُ عَنْهُمْ"
    assert alike(whole, part, same_verse=True)
    assert not alike(whole, part)


def test_only_the_verse_itself_is_a_verse():
    ref = {"kind": "quran", "items": [{"surah": 9, "ayah_from": 100, "ayah_to": 100}]}
    assert verse_of([ref], "قال تعالى:\nوَالسَّابِقُونَ الأَوَّلُونَ") == Verse(9, 100, 100)
    assert verse_of([ref], "﴿وَالسَّابِقُونَ الأَوَّلُونَ﴾") == Verse(9, 100, 100)
    assert verse_of([ref], "اعلم أرشدك الله لطاعته كما قال تعالى: وَالسَّابِقُونَ الأَوَّلُونَ") is None
    assert verse_of([ref, ref], "قال تعالى: وَالسَّابِقُونَ") is None
    assert verse_of([{"kind": "book", "items": [{"source": "صحيح الجامع"}]}], "قال تعالى: ...") is None

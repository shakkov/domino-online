import { isWeakPassword, PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { dictionary } from '@zxcvbn-ts/language-common'
import { AppError } from '../../errors.ts'

/** Русские пароли, которых нет в мировом списке из утечек. */
const RUSSIAN = `
  алгоритм александр александра алексей алена алина алиса анастасия ангел андрей анжела антон анютка арсенал
  артем артур бабушка барсик биология богдан бутылка вадим валентин валентина валерий валерия ванюша варвара
  василиса василий вероника виктор виктория виталий владимир владислав владик волшебник вячеслав галина геннадий
  георгий гитара господин данил даниил дашенька дедушка денис дельфин динамо дмитрий доброеутро дракон дубль
  евгений евгения екатерина елена елизавета жопа зайчик зайка звезда здравствуй зенит золото зоопарк иванов игорь
  илья интернет ирина йцукен йцукенг йцукенгш йцукенгшщз йцукенгшщзхъ капитан карина катюша киска кирилл клубника
  компьютер конфетка королева король космос котенок котик красавица красота кристина крокодил ксения кузнец
  лапочка лариса леонид лилия логин любимая любимый любовь людмила люблютебя мазафака максим малышка мамаипапа
  мамочка маргарита марина мария маруся машина медведь милашка мирослав михаил москва музыка надежда настя наталья
  наташа незнаю никита николай нинтендо новосибирск оксана олег ольга павел папамама пароль партизан петербург
  полина привет приветик приветпривет принцесса природа программа пушистик пятница радуга роман россия руслан
  самолет светлана семья сергей сережа сигнал собака солнце солнышко спартак станислав степан счастье татьяна
  телефон тигренок тимофей ублюдок украина ульяна универсал фокусник фотоаппарат футбол хозяин хоккей хорошо
  цветочек цска чемпион черепаха чудовище шоколад эдуард юлия юрий ябеда яблоко ярослав ячсмить фывапролдж фывапро
  домино нарды игрок монета
`
const common = new Set([...Object.values(dictionary['passwords-common']), ...RUSSIAN.trim().split(/\s+/)])

/** Частый пароль, в том числе повторённый дважды или с цифрами и знаками вокруг: «привет123», «!football1». */
export function isCommonPassword(password: string): boolean {
  const value = password.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
  const word = value.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
  const half = (s: string) => {
    const middle = s.slice(0, s.length / 2)
    return middle + middle === s ? middle : s
  }
  // Короткое слово среди множества цифр ничего не говорит о пароле.
  const candidates = word.length >= 4 && value.length - word.length <= 4 ? [value, word] : [value]
  return candidates.some((c) => common.has(c) || common.has(half(c)))
}

export function checkNewPassword(password: string, nickname: string) {
  if (password.length < PASSWORD_MIN) throw new AppError('PASSWORD_TOO_SHORT')
  if (password.length > PASSWORD_MAX) throw new AppError('PASSWORD_TOO_LONG')
  if (isWeakPassword(password, nickname) || isCommonPassword(password))
    throw new AppError('PASSWORD_TOO_WEAK')
}

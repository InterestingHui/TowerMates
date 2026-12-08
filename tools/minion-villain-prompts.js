// 在场 20 只小怪的「坏蛋造型」主体句（2026-12-08 用户点名：不要虫子老鼠，要骷髅/经典魔塔那种坏蛋）
// 画风走 minion-vector.js 已定版的赛璐璐 styleFor，本表只换「画什么」。
// 映射保留每只的战斗语义：solid→石头/铠甲（打不动）｜magic→骷髅法师/巫妖｜double→恶魔/狼人（凶）｜first→骷髅兵/哥布林。
// 族色（FAM）不动——它是威胁类型编码，同族同色是玩法信息。
module.exports = {
  '%': ['构', 'a menacing stone gargoyle warrior carved from dark grey granite, heavy armoured shoulders, '
    + 'one sharp horn, glowing amber eyes, a spiked stone club, weathered cracks, solid immovable stance'],
  '*': ['兽', 'a skeleton soldier, a cracked bone skull with glowing red eye sockets, '
    + 'a rusted iron padlock hanging from its neck, a broken short sword raised in one bony hand, '
    + 'a chain in the other, an evil grin'],
  '+': ['兽', 'a scarred orc warrior, green-grey skin, deep slash scars across the chest, '
    + 'a jagged iron axe, tusk teeth, broad shoulders, aggressive forward stance'],
  ',': ['亡', 'a lich, a skeleton in torn grey wizard robes, a bent wooden staff topped with a dim ember, '
    + 'hollow glowing eyes, bony hands raised casting a spell, a tall pointed hat bent to one side'],
  '-': ['亡', 'a hooded necromancer skeleton, a dark robe hiding the body, a bone face in shadow, '
    + 'holding a bronze incense censer with a thin curl of smoke, glowing pale eyes, one hand raised'],
  ':': ['构', 'an armoured stone sentinel, an ancient suit of plate armour with no body inside, '
    + 'a cracked helmet with a single glowing slit, a heavy tower shield, an immovable wide stance'],
  ';': ['异', 'a horned red demon, two curved black horns, leathery bat wings spread wide, '
    + 'sharp clawed hands, a spiked tail curling up, a sinister fanged grin, dark ember eyes'],
  '[': ['构', 'a bronze bell gargoyle, a bell-shaped armoured body with a horned head, '
    + 'two folded metal wings, glowing amber eyes, a heavy flared base, no legs'],
  ']': ['亡', 'a skeleton priest, a bone skull with a cracked bronze bell hanging at the belt, '
    + 'one bony hand holding a tall staff, a tattered dark robe, red eye sockets, a grim grin'],
  '^': ['构', 'a sinister black armoured knight, full plate armour with a closed visor, '
    + 'a glowing red slit for eyes, one heavy spiked mace held high, a tattered black plume, broad shoulders'],
  '_': ['构', 'a hellhound, a large dark iron-grey beast with glowing red eyes, '
    + 'jagged metal spikes along its back, bared fangs, four heavy paws, a low threatening crouch'],
  '`': ['异', 'a small winged imp demon, leathery wings spread wide, a horned head, '
    + 'a barbed stinger, clawed hands, a sinister fanged grin, menacing pose'],
  'e': ['异', 'a giant evil bat, broad leathery wings spread wide, pointed ears, bared fangs, '
    + 'glowing red eyes, an aggressive flying pose, clearly a villain'],
  'g': ['亡', 'a skeletal raven demon, dark feathered wings, a bird skull with glowing eyes, '
    + 'sharp bone talons, perched menacingly on a broken post'],
  'i': ['异', 'an armoured skeleton knight, a bone skull inside a dented iron helmet, '
    + 'a heavy spiked mace, a rusted breastplate, red eye slits through the visor, a wide heavy silhouette'],
  'q': ['构', 'a furnace demon, a stocky dark iron-skinned creature with a broken chimney on its back, '
    + 'ember light glowing in cracks between the plates, heavy clawed fists, a malevolent grin'],
  't': ['兽', 'a small goblin raider, green-grey skin, pointed ears, a rusted dagger, '
    + 'a leather eye patch, a sneaky evil grin, a hunched ready-to-pounce stance'],
  'w': ['构', 'a hooded executioner, a tall black armoured figure, '
    + 'a huge spiked pendulum weight hanging from chains in one hand, glowing red eyes under the hood'],
  'z': ['构', 'an iron-jawed ogre, a huge wedge-shaped armoured body, '
    + 'a row of jagged iron teeth along its heavy jaw, broad shoulders, one glowing eye, a crushing fist'],
  '}': ['兽', 'a werewolf warrior, hunched, a long snout with bared fangs, '
    + 'one oversized ivory tusk jutting from its jaw, a ragged rust-red pelt, clawed hands, a ferocious snarl'],
};

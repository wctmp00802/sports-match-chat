export const SPORTS_CATEGORIES = [
  {
    categoryId: "baseball",
    categoryName: "야구",
    tags: [
      { id: "kbo", label: "KBO", badgeLabel: "KBO" },
      { id: "mlb", label: "MLB", badgeLabel: "MLB" },
      { id: "npb", label: "NPB", badgeLabel: "NPB" },
      { id: "baseball_etc", label: "기타", badgeLabel: "야구·기타" },
    ],
  },
  {
    categoryId: "soccer",
    categoryName: "축구",
    tags: [
      { id: "kleague", label: "K리그", badgeLabel: "K리그" },
      { id: "epl", label: "EPL", badgeLabel: "EPL" },
      { id: "laliga", label: "라리가", badgeLabel: "라리가" },
      { id: "bundesliga", label: "분데스리가", badgeLabel: "분데스리가" },
      { id: "seriea", label: "세리에A", badgeLabel: "세리에A" },
      { id: "ucl", label: "챔피언스리그", badgeLabel: "챔피언스리그" },
      { id: "knt_soccer", label: "국대축구", badgeLabel: "국대축구" },
      { id: "soccer_etc", label: "기타", badgeLabel: "축구·기타" },
    ],
  },
  {
    categoryId: "motor",
    categoryName: "모터스포츠",
    tags: [
      { id: "f1", label: "F1", badgeLabel: "F1" },
      { id: "motogp", label: "모토GP", badgeLabel: "모토GP" },
      { id: "rally", label: "랠리", badgeLabel: "랠리" },      
      { id: "indycar", label: "인디카", badgeLabel: "인디카" },      
      { id: "motorsport_etc", label: "기타", badgeLabel: "모터스포츠·기타" },
    ],
  },
    {
    categoryId: "basket",
    categoryName: "농구",
    tags: [
      { id: "nba", label: "NBA", badgeLabel: "NBA" },
      { id: "kbl", label: "KBL", badgeLabel: "KBL" },
      { id: "wkbl", label: "WKBL", badgeLabel: "WKBL" },
      { id: "basket_etc", label: "기타", badgeLabel: "농구·기타" },
    ],
  },
    {
    categoryId: "volley",
    categoryName: "배구",
    tags: [
      { id: "vleague_m", label: "V리그(남배)", badgeLabel: "V리그(남배)" },
      { id: "vleague_w", label: "V리그(여배)", badgeLabel: "V리그(여배)" },
      { id: "volley_etc", label: "기타", badgeLabel: "배구·기타" },
    ],
  },
  {
    categoryId: "esports",
    categoryName: "e스포츠",
    tags: [
      { id: "lol", label: "리그오브레전드", badgeLabel: "리그오브레전드" },
      { id: "valorant", label: "발로란트", badgeLabel: "발로란트" },
      { id: "overwatch", label: "오버워치", badgeLabel: "오버워치" },
      { id: "esports_etc", label: "기타", badgeLabel: "이스포츠·기타" },
    ],
  },
    {
    categoryId: "etc",
    categoryName: "기타 종목",
    tags: [
      { id: "tennis", label: "테니스", badgeLabel: "테니스" },
      { id: "badminton", label: "배드민턴", badgeLabel: "배드민턴" },
      { id: "golf", label: "골프", badgeLabel: "골프" },
      { id: "ufc", label: "UFC/격투기", badgeLabel: "UFC/격투기" },
      { id: "figure_winter", label: "피겨/동계", badgeLabel: "피겨/동계" },
      { id: "running_health", label: "러닝/헬스", badgeLabel: "러닝/헬스" },
      { id: "swimming", label: "수영", badgeLabel: "수영" },
      { id: "fencing", label: "펜싱", badgeLabel: "펜싱" }, 
      { id: "NFL", label: "NFL", badgeLabel: "NFL" },
      { id: "icehockey", label: "아이스하키", badgeLabel: "아이스하키" },
      { id: "sports_etc", label: "기타", badgeLabel: "기타 종목" },
    ],
  },
];

export const TAG_MAP = Object.fromEntries(
  SPORTS_CATEGORIES.flatMap((cat) =>
    cat.tags.map((tag) => [
      tag.id,
      { ...tag, categoryId: cat.categoryId, categoryName: cat.categoryName },
    ])
  )
);

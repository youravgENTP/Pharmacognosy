export type MnemonicAssignment = {
  label: string;
  userNames: string[];
  drugs: string[];
};

export const mnemonicAssignments: MnemonicAssignment[] = [
  {
    label: "은재",
    userNames: ["은재", "이은재"],
    drugs: [
      // 중요생약 (14)
      "다엽", "디기탈리스엽", "은행엽", "코카",
      "상백피", "키나", "괴화", "제충국",
      "고목", "목통", "영지", "녹용", "사향", "면실유",

      // 연관생약 (4)
      "복수초", "영란", "해총", "상엽",

      // 중간 중요도 (5)
      "형개", "송지", "안식향", "아선약", "저령",

      // 비중요생약 (28)
      "저백피", "해동피", "원화", "귀전우",
      "소목", "천축황", "골쇄보", "계내금",
      "백강잠", "서각", "석결명", "저담",
      "젤라틴", "지룡", "천산갑", "겨기름",
      "경화유", "야자유", "목납", "우지",
      "카카오지", "동록유", "박하유", "오렌지유",
      "장목", "아라비아고무", "백반", "천연규산알루미늄",
    ],
  },
  {
    label: "형진",
    userNames: ["형진", "윤형진"],
    drugs: [
      // 중요생약 (14)
      "우바우르시", "계피", "오가피", "황백",
      "후박", "신이", "정향", "홍화",
      "맥각", "복령", "간유", "섬수",
      "우황", "웅담",

      // 연관생약 (6)
      "월귤엽", "가시오가피", "한후박",
      "인동", "맥아", "복신",

      // 중간 중요도 (6)
      "감다", "목단피", "금은화",
      "유향", "건조효모", "꿀",

      // 비중요생약 (25)
      "콘듀란고", "감국", "조구등", "침향",
      "아위", "용뇌", "크리사로빈", "귀판",
      "반묘", "선퇴", "오공", "자하거",
      "동백유", "들기름", "아마인유", "올리브유",
      "채종유", "피마자유", "돈지", "계피유",
      "장뇌", "정향유", "헤노포디유", "탈지면",
      "카올린",
    ],
  },
  {
    label: "서현",
    userNames: ["서현", "숭숭라이드"],
    drugs: [
      // 중요생약 (15)
      "센나엽", "야보란디", "두충", "요힘바",
      "주목", "사프란", "시나화", "카모밀라",
      "하고초", "알로에", "오배자", "큐라레",
      "아편가루", "동충하초", "참기름",

      // 연관생약 (1)
      "자단향",

      // 중간 중요도 (5)
      "카스카라사그라다피", "몰약", "한천",
      "해인초", "연지충",

      // 비중요생약 (30)
      "연초", "청대", "측백엽", "고련피",
      "백선피", "석류피", "선복화", "백단향",
      "조각자", "노봉방", "모려", "상표초",
      "영양각", "용골", "전갈", "정제쉘락",
      "낙화생유", "옥수수기름", "콩기름", "경유",
      "정제라놀린", "카르나우바납", "황납",
      "유칼리유", "테레빈유", "전분", "크라가칸타",
      "석고", "주사", "탈크",
    ],
  },
];

export function assignmentForUser(name: string) {
  const normalized = normalizeAssignmentName(name);
  return mnemonicAssignments.find((assignment) => assignment.userNames.some((userName) => normalized === normalizeAssignmentName(userName)));
}

export function assignmentNameVariants(name: string) {
  const withoutParenthetical = name.replace(/\([^)]*\)/g, "");
  return [...new Set([name, withoutParenthetical, ...withoutParenthetical.split(/[·/,]/)])]
    .map(normalizeAssignmentName)
    .filter(Boolean);
}

export function assignedDrugIds(assignment: MnemonicAssignment, drugs: Array<{ id: string; koreanName: string }>) {
  const assignedNames = assignment.drugs.map(assignmentNameVariants);
  return drugs
    .filter((drug) => {
      const drugNames = assignmentNameVariants(drug.koreanName);
      return assignedNames.some((names) => names.some((name) => drugNames.includes(name)));
    })
    .map((drug) => drug.id);
}

export function normalizeAssignmentName(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("ko-KR").replace(/[\s·/()\[\]{}_-]/g, "");
}

export function createPlan(seed) {
  return {
    name: "计算机科学与技术",
    version: "2026版",
    source: "2026版人才培养方案 · 附表1（第15—20页）",
    threshold: 0.6,
    confirmed: false,
    requirements: [...seed.requirements],
    points: seed.points.map((p) => ({
      ...p,
      supports: p.supports.map((s) => ({
        ...s,
        originalWeight: s.weight,
        goals: [],
      })),
    })),
    courses: seed.courses.map((name) => ({
      name,
      teacher: "",
      teacherId: "",
      goals: [],
    })),
    cycles: [
      {
        id: "2026",
        name: "2026级",
        scores: {},
        submitted: {},
        bindings: {},
        locked: false,
      },
    ],
    audit: [],
  };
}
export function equalGoalWeights(goals) {
  return goals.map(({ id }) => ({ id, weight: 1 / goals.length }));
}

export function evaluate(plan, cycleId) {
  const cycle = plan.cycles.find((c) => c.id === cycleId);
  if (!cycle) throw Error("评价批次不存在");
  // P0-03: 优先采用该届次独立绑定的培养方案版本，未单独配置时平滑回退到工作区共享方案
  const effective = cycle.plan ?? plan;
  const usingTables = effective.courses.some(c=>c.syllabusTargets!==undefined);
  const points = effective.points.map((p) => {
    const issues = [];
    let value = 0;
    const sum = p.supports.reduce((a, s) => a + s.weight, 0);
    if (!p.supports.length || Math.abs(sum - 1) > 0.000001)
      issues.push("课程权重合计须为1，当前" + sum.toFixed(3));
    const details = p.supports.map((s) => {
      const c = effective.courses.find((c) => c.name === s.course);
      // A missing OBJ allocation defaults to the course mean. Never replace
      // a partial allocation, or recalculate a frozen version under a new rule.
      const gs = !usingTables && !s.goals?.length && c?.goals.length &&
        !cycle.locked && !cycle.archivedReport && !cycle.snapshot &&
        cycle.phase !== "已发布" && cycle.phase !== "院级审核"
        ? equalGoalWeights(c.goals)
        : s.goals || [];
      let result = 0;
      const errors = [];
      if (
        !gs.length ||
        Math.abs(gs.reduce((a, g) => a + g.weight, 0) - 1) > 0.000001
      )
        errors.push("课程目标映射未完善");
      for (const g of gs) {
        const v = cycle.scores[s.course]?.[g.id];
        if (
          !c?.goals.some((x) => x.id === g.id) ||
          !Number.isFinite(v) ||
          v < 0 ||
          v > 1
        )
          errors.push("课程目标达成度缺失");
        else result += v * g.weight;
      }
      if (!cycle.submitted[s.course]) errors.push("教师尚未提交");
      if (errors.length)
        issues.push(s.course + "：" + [...new Set(errors)].join("、"));
      else value += s.weight * result;
      return { ...s, goals: gs, value: errors.length ? null : result, errors };
    });
    return { ...p, sum, value: issues.length ? null : value, issues, details };
  });
  const requirements = effective.requirements.map((name, i) => {
    const ps = points.filter((p) => Number(p.id.split("-")[0]) === i + 1);
    const ready = ps.length > 0 && ps.every((p) => p.value !== null);
    const min = ready ? Math.min(...ps.map((p) => p.value)) : null;
    return {
      id: i + 1,
      name,
      value: min,
      minimum: ready
        ? ps.filter((p) => Math.abs(p.value - min) < 1e-9).map((p) => p.id)
        : [],
      points: ps.map((p) => p.id),
    };
  });
  const approval = cycle.plan ? cycle.planApproval : plan.approval;
  const ready =
    effective.confirmed &&
    (!approval || approval.status === "已通过") &&
    points.length > 0 &&
    requirements.every((r) => r.value !== null);
  return {
    points,
    requirements,
    ready,
    minimum: ready ? Math.min(...requirements.map((r) => r.value)) : null,
    issues: points.reduce((n, p) => n + p.issues.length, 0),
  };
}
export function validatePlan(p) {
  if (
    !p ||
    typeof p.name !== "string" ||
    !p.name.trim() ||
    !Array.isArray(p.points) ||
    !p.points.length ||
    p.points.length > 150 ||
    !Array.isArray(p.courses) ||
    p.courses.length > 500
  )
    throw Error("培养方案格式不正确");
  if (!Number.isFinite(p.threshold) || p.threshold < 0 || p.threshold > 1)
    throw Error("达标阈值应在0至1之间");
  if (
    !Array.isArray(p.requirements) ||
    !p.requirements.length ||
    p.requirements.length > 30 ||
    p.requirements.some((x) => typeof x !== "string" || !x.trim())
  )
    throw Error("毕业要求不能为空");
  const ids = new Set(),
    names = new Set();
  for (const c of p.courses) {
    if (typeof c.name !== "string" || !c.name.trim() || names.has(c.name))
      throw Error("课程名称为空或重复");
    names.add(c.name);
    if (!Array.isArray(c.goals) || c.goals.length > 30)
      throw Error("课程目标格式不正确");
    const gs = new Set();
    for (const g of c.goals) {
      if (!g.id || gs.has(g.id) || !g.name)
        throw Error("课程目标编号重复或名称为空");
      gs.add(g.id);
    }
  }
  for (const pt of p.points) {
    if (
      !/^\d+-\d+$/.test(pt.id) ||
      ids.has(pt.id) ||
      +pt.id.split("-")[0] > p.requirements.length ||
      +pt.id.split("-")[0] < 1
    )
      throw Error("观测点编号非法或重复");
    ids.add(pt.id);
    if (!Array.isArray(pt.supports) || !pt.supports.length)
      throw Error("观测点必须有支撑课程");
    const cs = new Set();
    for (const s of pt.supports) {
      if (
        !names.has(s.course) ||
        cs.has(s.course) ||
        !Number.isFinite(s.weight) ||
        s.weight < 0 ||
        s.weight > 1
      )
        throw Error("支撑课程重复、缺失或权重越界");
      cs.add(s.course);
      if (!Array.isArray(s.goals)) throw Error("缺少目标映射数组");
      const gs = new Set();
      for (const g of s.goals) {
        if (
          gs.has(g.id) ||
          !p.courses
            .find((c) => c.name === s.course)
            .goals.some((x) => x.id === g.id) ||
          !Number.isFinite(g.weight) ||
          g.weight < 0 ||
          g.weight > 1
        )
          throw Error("目标映射无效");
        gs.add(g.id);
      }
    }
  }
  if (
    p.confirmed &&
    (!p.requirements.every((_, i) =>
      p.points.some((pt) => Number(pt.id.split("-")[0]) === i + 1),
    ) ||
      p.points.some(
        (pt) => Math.abs(pt.supports.reduce((a, s) => a + s.weight, 0) - 1) > 1e-6,
      ))
  )
    throw Error("定版前请确保每项毕业要求均有观测点且各观测点课程权重合计为 1.00");
}

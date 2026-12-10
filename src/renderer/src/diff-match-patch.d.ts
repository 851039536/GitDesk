/**
 * `diff-match-patch` 的 ambient 类型声明。
 *
 * 上游 1.0.5 只发 `index.js`（CommonJS，`module.exports = diff_match_patch`），没有随包 d.ts。
 * 这里只补本项目实际用到的面，不照抄整份实现：多声明一个方法就意味着将来它悄悄换了签名也没人发现。
 * 单独成文件（不能塞进 `env.d.ts`）：那个文件有顶层 `export {}`，是模块，里面的
 * `declare module "x"` 会被当成「模块扩展」而不是「模块声明」。
 */
declare module "diff-match-patch" {
  class DiffMatchPatch {
    /** 单次 diff_main 的 wall-clock 预算（秒）；>0 时超时即放弃最优解、返回粗粒度差异 */
    Diff_Timeout: number
    /** 差分算子序列：`0` 两侧相同、`-1` 仅 text1 有、`1` 仅 text2 有 */
    diff_main(text1: string, text2: string): Array<[number, string]>
    /** 就地做语义清理：把零散的小差异合并成「整词 / 整句」级差异 */
    diff_cleanupSemantic(diffs: Array<[number, string]>): void
  }
  export default DiffMatchPatch
}

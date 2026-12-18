import java.util.Arrays;

/**
 * LeetCode 209 · 长度最小的子数组
 *
 * 说明：题库仓库（algorithm-interview-patterns）里这一题的 Java 类是空的 —— 仓库作者
 * 只写了 JS 版。本文件由算法学习站补齐，风格与仓库其余 Java 解法保持一致：
 * 一个 public class LeetCode_209，入口方法名与 JS 版的 minSubArrayLen 对齐。
 *
 * 思路（滑动窗口 + 正数数组这一前提）：
 * 1. nums 全是正数，所以窗口和随着 right 右移单调不减，随着 left 右移单调不增。
 * 2. 每当窗口和 >= target，就尝试收缩 left（让长度更短），并更新最短长度。
 * 3. 全程没出现过合法窗口时，返回 0。
 */
public class LeetCode_209 {

    public static int minSubArrayLen(int target, int[] nums) {
        int left = 0;
        int min = Integer.MAX_VALUE;
        int sum = 0;

        for (int right = 0; right < nums.length; right++) {
            sum += nums[right];
            while (sum >= target) {
                min = Math.min(min, right - left + 1);
                sum -= nums[left];
                left++;
            }
        }
        return min != Integer.MAX_VALUE ? min : 0;
    }

    public static void main(String[] args) {
        System.out.println(minSubArrayLen(7, new int[]{2, 3, 1, 2, 4, 3})); // 2
        System.out.println(minSubArrayLen(4, new int[]{1, 4, 4}));         // 1
        System.out.println(minSubArrayLen(11, new int[]{1, 1, 1, 1, 1, 1, 1, 1})); // 0
    }
}

import java.util.Arrays;

/**
 * LeetCode 1004 · 二进制字符串类型的子集
 *
 * 说明：题库仓库（algorithm-interview-patterns）里这一题的 Java 类是空的 —— 仓库作者
 * 只写了 JS 版。本文件由算法学习站补齐，风格与仓库其余 Java 解法保持一致：
 * 一个 public class LeetCode_1004，入口方法名与 JS 版的 longestOnes 对齐。
 *
 * 思路（滑动窗口）：
 * 1. 窗口内最多允许有 k 个 0（把它们翻成 1 即可）。
 * 2. right 每次右移，把新元素收进窗口，数一数窗口里有多少个 0。
 * 3. zeros 超过 k 时，把 left 右移一格；如果移出去的是 0，zeros 减一。
 * 4. 循环结束时，left 一定是最靠左的合法起点，答案就是 nums.length - left。
 */
public class LeetCode_1004 {

    public static int longestOnes(int[] nums, int k) {
        int left = 0;
        int zeros = 0;

        for (int right = 0; right < nums.length; right++) {
            if (nums[right] == 0) {
                zeros++;
            }

            // 注意是 if 而不是 while：窗口只需要收缩一格就能重新合法
            if (zeros > k) {
                if (nums[left] == 0) {
                    zeros--;
                }
                left++;
            }
        }
        // 剩余窗口长度即答案
        return nums.length - left;
    }

    public static void main(String[] args) {
        System.out.println(longestOnes(new int[]{0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1}, 3)); // 10
        System.out.println(longestOnes(new int[]{1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 0}, 2)); // 6
    }
}

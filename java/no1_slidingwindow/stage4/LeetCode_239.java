import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Deque;

/**
 * LeetCode 239 · 滑动窗口最大值
 *
 * 说明：题库仓库（algorithm-interview-patterns）里这一题的 Java 类是空的 —— 仓库作者
 * 只写了 JS 版。本文件由算法学习站补齐，风格与仓库其余 Java 解法保持一致：
 * 一个 public class LeetCode_239，入口方法名与 JS 版的 maxSlidingWindow 对齐。
 *
 * 思路（单调递减队列）：
 * 1. 队列里存下标，对应的值从队首到队尾单调递减 —— 队首永远是当前窗口的最大值。
 * 2. 新元素进来时，把队尾所有「比它小或相等」的下标弹掉（它们不可能再成为最大值）。
 * 3. 队首下标滑出窗口左边界时，从队首弹出。
 * 4. 窗口装满 k 个元素后，队首对应的值就是这一轮窗口的最大值。
 */
public class LeetCode_239 {

    public static int[] maxSlidingWindow(int[] nums, int k) {
        int[] result = new int[nums.length - k + 1];
        // 存下标，对应的值单调递减
        Deque<Integer> dq = new ArrayDeque<>();

        for (int right = 0; right < nums.length; right++) {
            // 1. 队尾比新元素小的，弹掉
            while (!dq.isEmpty() && nums[dq.peekLast()] <= nums[right]) {
                dq.pollLast();
            }
            dq.offerLast(right);

            // 2. 队头滑出窗口左边界（left = right - k + 1）
            if (!dq.isEmpty() && dq.peekFirst() <= right - k) {
                dq.pollFirst();
            }

            // 3. 窗口满 k 个才记录
            if (right >= k - 1) {
                result[right - k + 1] = nums[dq.peekFirst()];
            }
        }
        return result;
    }

    public static void main(String[] args) {
        System.out.println(Arrays.toString(maxSlidingWindow(new int[]{1, 3, -1, -3, 5, 3, 6, 7}, 3))); // [3,3,5,5,6,7]
        System.out.println(Arrays.toString(maxSlidingWindow(new int[]{1}, 1)));                        // [1]
    }
}

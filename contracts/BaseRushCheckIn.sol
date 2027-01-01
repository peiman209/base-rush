
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract BaseRushCheckIn {
    uint256 public constant CHECK_IN_INTERVAL = 1 days;

    mapping(address => uint256) public lastCheckIn;

    event DailyCheckIn(
        address indexed player,
        uint256 timestamp
    );

    function checkIn() external {
        uint256 last = lastCheckIn[msg.sender];

        require(
            last == 0 || block.timestamp >= last + CHECK_IN_INTERVAL,
            "Already checked in today"
        );

        lastCheckIn[msg.sender] = block.timestamp;

        emit DailyCheckIn(
            msg.sender,
            block.timestamp
        );
    }

    function canCheckIn(address player)
        external
        view
        returns (bool)
    {
        uint256 last = lastCheckIn[player];

        return (
            last == 0 ||
            block.timestamp >= last + CHECK_IN_INTERVAL
        );
    }
}
